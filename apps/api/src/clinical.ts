import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { can, currentUser } from './access.js';
import { orderableTests } from './catalog.js';
import type { Notifier } from './notifications.js';
import { acrossBranches, branchOf, mayUse, withoutPrices } from './branches.js';

// Doctor suggestions and the patient record.
// A doctor suggests lab tests and/or medicines for a patient. Each part is stored as its own suggestion
// (type "tests" or "medicines") so the laboratory and the pharmacy complete them independently: a lab
// order or a sale created from a suggestion marks it Done. Doses and instructions are the doctor's own
// free text; the system supplies no clinical defaults.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const optionalText=(v:unknown,label:string,max:number)=>{if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||v.trim().length>max)fail(`${label} must be up to ${max} characters.`);return v.trim();};

type DoctorScope=()=>Promise<Set<string>|null>;

export function registerClinical(app:Express,store:Store,tenant:string,notifier:Notifier,doctorPatientIds:DoctorScope){
 const findPatient=async(id:string)=>{const p=(await store.list('patients',tenant)).find(x=>x.id===id);if(!p)fail('Patient not found.',404);return p;};

 app.post('/api/patients/:id/suggestions',async(req,res)=>{
  const user=currentUser(),patient=await findPatient(String(req.params.id));
  if(patient.archived)fail('This patient is archived. Restore the patient before adding suggestions.');
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(b).filter(k=>!['testIds','medicines','note'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const testIds=b.testIds??[],meds=b.medicines??[];
  if(!Array.isArray(testIds)||testIds.length>20||testIds.some((x:unknown)=>typeof x!=='string')||new Set(testIds).size!==testIds.length)fail('Choose up to 20 different tests.');
  if(!Array.isArray(meds)||meds.length>30)fail('Add up to 30 medicines.');
  if(!testIds.length&&!meds.length)fail('Suggest at least one test or medicine.');
  const note=optionalText(b.note,'Note',500);
  let tests:Data[]=[];
  if(testIds.length){const r=await orderableTests(store,tenant,testIds);if(!r.tests)fail(r.error==='Select an existing patient and valid, distinct tests.'?'Choose tests from the test list.':r.error!);tests=r.tests.map(t=>({id:t.id,name:t.name,sample:t.sample}));}
  const stock=meds.length?await store.list('medicines',tenant):[];
  const medicines=meds.map((m:any)=>{
   if(!m||typeof m!=='object')fail('Each medicine needs a name.');
   const extra=Object.keys(m).filter(k=>!['medicineId','name','quantity','instructions'].includes(k));
   if(extra.length)fail(`Unknown medicine fields: ${extra.join(', ')}.`);
   let line:Data;
   if(m.medicineId!==undefined&&m.medicineId!==null&&m.medicineId!==''){
    const found=stock.find(x=>x.id===m.medicineId);if(!found)fail('A selected medicine is no longer in the stock list.');
    line={id:randomUUID(),medicineId:found.id,name:found.name,strength:found.strength||'',form:found.form||''};
   }else{
    if(typeof m.name!=='string'||m.name.trim().length<2||m.name.trim().length>120)fail('Each medicine needs a name of 2–120 characters.');
    line={id:randomUUID(),medicineId:null,name:m.name.trim(),strength:'',form:''};
   }
   if(m.quantity!==undefined&&m.quantity!==null&&m.quantity!==''&&(!Number.isInteger(m.quantity)||m.quantity<1||m.quantity>10_000))fail('Quantity must be a whole number from 1 to 10,000.');
   return {...line,quantity:Number.isInteger(m.quantity)?m.quantity:null,instructions:optionalText(m.instructions,'Instructions',200)};
  });
  const at=new Date().toISOString(),groupId=randomUUID();
  const base={patientId:patient.id,patientName:patient.name,mrn:patient.mrn,doctorId:patient.doctorId??null,note,status:'Pending',groupId,createdAt:at,createdBy:user.email,createdByName:user.name};
  const created:Data[]=[];
  if(tests.length)created.push(await store.add('suggestions',tenant,{id:randomUUID(),type:'tests',tests,...base}));
  if(medicines.length)created.push(await store.add('suggestions',tenant,{id:randomUUID(),type:'medicines',medicines,...base}));
  const params={patientName:patient.name,mrn:patient.mrn,doctorName:user.name};
  if(tests.length)await notifier.toRole('lab',{type:'suggestion.tests',params:{...params,count:tests.length},patientId:patient.id});
  if(medicines.length)await notifier.toRole('pharmacy',{type:'suggestion.medicines',params:{...params,count:medicines.length},patientId:patient.id});
  res.status(201).json(created);
 });

 app.get('/api/suggestions',async(req,res)=>{
  const mine=await doctorPatientIds();
  const type=req.query.type,status=req.query.status;
  if(type!==undefined&&type!=='tests'&&type!=='medicines')fail('Type must be tests or medicines.');
  if(status!==undefined&&!['Pending','Done','Cancelled'].includes(String(status)))fail('Status must be Pending, Done or Cancelled.');
  res.json((await store.list('suggestions',tenant)).filter(s=>(!mine||mine.has(s.patientId))&&(!type||s.type===type)&&(!status||s.status===status)).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))));
 });

 app.post('/api/suggestions/:id/cancel',async(req,res)=>{
  const mine=await doctorPatientIds(),user=currentUser();
  const s=(await store.list('suggestions',tenant)).find(x=>x.id===String(req.params.id));
  if(!s||(mine&&!mine.has(s.patientId)))fail('Suggestion not found.',404);
  const reason=optionalText(req.body?.reason,'Reason',200);
  const updated=await store.update('suggestions',tenant,s.id,{status:'Cancelled',cancelReason:reason,cancelledAt:new Date().toISOString(),cancelledBy:user.email},'Pending');
  if(!updated)fail('Only pending suggestions can be cancelled. Refresh to see the latest status.',409);
  res.json(updated);
 });

 // Everything about one patient that the signed-in role may see, from every branch: the medical history is
 // shared. Pharmacy prices are shown only to roles that can view sales, and prices of a branch only to its
 // own staff; others see what was dispensed and when.
 app.get('/api/patients/:id/record',async(req,res)=>{
  const user=currentUser(),patient=await findPatient(String(req.params.id));
  const {dedupe,...safe}=patient;
  const showPrices=can(user,'sales.view');
  const history=(kind:string)=>acrossBranches(async()=>(await store.list(kind,tenant)).filter(x=>x.patientId===patient.id).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))));
  const sales=(await history('pharmacySales'))
   .map(s=>showPrices&&mayUse(user,branchOf(s))?s:{id:s.id,...(s.branchId?{branchId:s.branchId}:{}),number:s.number,createdAt:s.createdAt,items:s.items.map((i:Data)=>({medicineId:i.medicineId,name:i.name,strength:i.strength,form:i.form,quantity:i.quantity}))});
  res.json({
   patient:safe,
   orders:can(user,'orders.view')?(await history('orders')).map(o=>mayUse(user,branchOf(o))?o:withoutPrices(o)):null,
   sales,
   pricesShown:showPrices,
   suggestions:can(user,'suggestions.view')?await history('suggestions'):null,
  });
 });
}

/** Validates a suggestion an order or sale is being created from; returns it, or null when none was sent. */
// The patient may go to another branch than the one that made the suggestion.
export async function pendingSuggestion(store:Store,tenant:string,id:unknown,type:'tests'|'medicines',patientId:string|null){
 if(id===undefined||id===null||id==='')return null;
 const s=typeof id==='string'?(await acrossBranches(()=>store.list('suggestions',tenant))).find(x=>x.id===id):undefined;
 if(!s||s.type!==type||s.patientId!==patientId)fail('This suggestion does not belong to the selected patient.');
 if(s.status!=='Pending')fail('This suggestion has already been completed or cancelled. Refresh to see its status.',409);
 return s;
}
/** Marks a suggestion Done after its order or sale was created. Best effort: the order or sale stands either way. */
export async function completeSuggestion(store:Store,tenant:string,s:Data|null,link:Record<string,string>,actor:string){
 if(!s)return;
 try{await store.update('suggestions',tenant,s.id,{status:'Done',...link,completedAt:new Date().toISOString(),completedBy:actor},'Pending');}catch{/* best effort */}
}
