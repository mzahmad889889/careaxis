import type { Express } from 'express';
import { can, currentUser } from './access.js';
import { orderSelection } from './lab-starter.js';
import type { Store, Data } from './store.js';
import { allSamplesCollected } from './samples.js';
import type { Notifier } from './notifications.js';

// Flags are derived only from limits the laboratory enters with each result.
// No reference limits, units or defaults are supplied by the system.
type Flag='Low'|'High'|'Within range'|null;
// section and reference come from the test's report template (the reference is printed as written).
type Result={testId:string;parameter:string;type:'numeric'|'text';value:number|string;unit:string|null;low:number|null;high:number|null;flag:Flag;section?:string;reference?:string};
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const ROW_ERROR='Each result needs an ordered test, a parameter name, a result type and a value. Units are optional (40 characters max). Reference limits are optional numbers, only for numeric results, with the lower limit not above the upper limit.';
const absent=(v:unknown)=>v===undefined||v===null;
function optionalLimit(v:unknown):number|null{if(absent(v))return null;if(typeof v!=='number'||!Number.isFinite(v))fail(ROW_ERROR);return v;}
function optionalUnit(v:unknown):string|null{if(absent(v))return null;if(typeof v!=='string'||v.trim().length>40)fail(ROW_ERROR);return v.trim()||null;}
function flagFor(value:number,low:number|null,high:number|null):Flag{
 if(low===null&&high===null)return null;
 if(low!==null&&value<low)return 'Low';
 if(high!==null&&value>high)return 'High';
 return 'Within range';
}
function validateRow(r:any,order:Data):Result{
 if(!r||typeof r!=='object'||!order.tests.some((t:any)=>t.id===r.testId)||typeof r.parameter!=='string'||!r.parameter.trim()||r.parameter.length>80)fail(ROW_ERROR);
 const unit=optionalUnit(r.unit),base:Pick<Result,'testId'|'parameter'|'unit'|'section'|'reference'>={testId:r.testId as string,parameter:r.parameter.trim() as string,unit};
 for(const [k,max] of [['section',60],['reference',200]] as const){
  if(absent(r[k]))continue;
  if(typeof r[k]!=='string'||r[k].length>max)fail(`Each result ${k} must be text of up to ${max} characters.`);
  if(r[k].trim())base[k]=r[k].trim();
 }
 if(r.type==='numeric'){
  if(typeof r.value!=='number'||!Number.isFinite(r.value))fail(ROW_ERROR);
  const low=optionalLimit(r.low),high=optionalLimit(r.high);
  if(low!==null&&high!==null&&low>high)fail(ROW_ERROR);
  return {...base,type:'numeric',value:r.value,low,high,flag:flagFor(r.value,low,high)};
 }
 if(r.type==='text'){
  if(typeof r.value!=='string'||!r.value.trim()||r.value.trim().length>200||!absent(r.low)||!absent(r.high))fail(ROW_ERROR);
  return {...base,type:'text',value:r.value.trim(),low:null,high:null,flag:null};
 }
 return fail(ROW_ERROR);
}
function validateResults(input:unknown,order:Data):Result[]{
 if(!Array.isArray(input)||!input.length||input.length>100)fail('Enter at least one parameter for every ordered test (maximum 100 parameters).');
 const seen=new Set<string>();
 const rows=input.map(r=>{
  // The same parameter may appear in two sections of one report (for example a CBC's differential and absolute counts).
  const row=validateRow(r,order),key=row.testId+':'+(row.section||'').toLowerCase()+':'+row.parameter.toLowerCase();
  if(seen.has(key))fail('Remove duplicate parameters within the same test.');seen.add(key);return row;
 });
 if(order.tests.some((t:any)=>!rows.some(r=>r.testId===t.id)))fail('Every ordered test needs at least one result parameter.');
 return rows;
}
function validateReason(input:unknown):string{
 if(typeof input!=='string'||!input.trim()||input.trim().length>500)fail('Enter a reason for returning these results (up to 500 characters).');
 return input.trim();
}

export function registerResults(app:Express,store:Store,tenant:string,actorOf:()=>string,notifier?:Notifier,doctorPatientIds:()=>Promise<Set<string>|null>=async()=>null){
 // Tells the patient's doctor that results are ready for review or verified.
 const tellDoctor=async(order:Data,type:'results.review'|'results.verified')=>{
  if(!notifier)return;
  const patient=(await store.list('patients',tenant)).find(p=>p.id===order.patientId);
  await notifier.toDoctorOf(patient?.doctorId,{type,params:{patientName:order.patientName,orderNumber:order.number},patientId:order.patientId,orderId:order.id});
 };
 const find=async(id:string)=>{const order=(await store.list('orders',tenant)).find(o=>o.id===id);if(!order)fail('Order not found.',404);return order;};
 const changed=()=>fail('This order changed. Refresh before continuing.',409);
 // One screen: patient, tests, results, print. Saves a normal lab order with its results already entered.
 // Reviewers (doctors and administrators) can verify it at once; others leave it awaiting review. Tests
 // without a price are billed Rs. 0. requestId makes a repeated submission return the same order.
 app.post('/api/lab-reports',async(req,res)=>{const actor=actorOf(),u=currentUser(),reviewer=can(u,'results.review');
  if(!reviewer&&!(can(u,'results.enter')&&can(u,'orders.create')))fail('Your role does not allow this action. Ask an administrator if you need access.',403);
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(b).filter(k=>!['requestId','patientId','testIds','packageIds','results','notes','collectedAt','sampleLabel','verify'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  if(typeof b.requestId!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(b.requestId))fail('Send a request id.');
  if(b.verify!==undefined&&typeof b.verify!=='boolean')fail('Verify must be true or false.');
  if(b.verify&&!reviewer)fail('Only a doctor or administrator can verify a report.',403);
  const mine=await doctorPatientIds(),patient=(await store.list('patients',tenant)).find(p=>p.id===b.patientId&&(!mine||mine.has(p.id)));
  if(!patient)fail('Patient not found.',404);
  if(patient.archived)fail('This patient is archived. Restore the patient before creating an order.');
  const again=async()=>{
   const o=(await store.list('orders',tenant)).find(x=>x.id===b.requestId);if(!o)return null;
   if(!o.quickReport||o.patientId!==patient.id)fail('This request was already used. Start a new report.',409);
   return o;
  };
  const saved=await again();if(saved){res.json(saved);return;}
  const testIds=b.testIds??[],packageIds=b.packageIds??[];
  const distinct=(v:unknown,max:number)=>Array.isArray(v)&&v.length<=max&&new Set(v).size===v.length&&v.every(id=>typeof id==='string');
  if(!distinct(testIds,20)||!distinct(packageIds,10)||!(testIds.length+packageIds.length))fail('Select valid, distinct tests and packages.');
  const chosen=await orderSelection(store,tenant,testIds,packageIds,{allowUnpriced:true});
  if(!chosen.tests)fail(chosen.error!);
  const results=validateResults(b.results,{id:'',tests:chosen.tests});
  if(b.notes!==undefined&&b.notes!==null&&(typeof b.notes!=='string'||b.notes.trim().length>500))fail('Report notes must be text of up to 500 characters.');
  const sampleLabel=b.sampleLabel??'';if(typeof sampleLabel!=='string'||sampleLabel.trim().length>30)fail('Sample ID must be up to 30 characters.');
  const now=Date.now(),at=new Date(now).toISOString();
  const collectedMs=b.collectedAt===undefined||b.collectedAt===null||b.collectedAt===''?now:typeof b.collectedAt==='string'?Date.parse(b.collectedAt):NaN;
  if(!Number.isFinite(collectedMs)||collectedMs>now+300_000||collectedMs<now-30*86_400_000)fail('Sample collection time must be within the last 30 days and not in the future.');
  const status=b.verify?'Verified':'Review';
  const order={id:b.requestId,number:'LAB-'+b.requestId.slice(0,8).toUpperCase(),patientId:patient.id,patientName:patient.name,tests:chosen.tests,...(chosen.packages.length?{packages:chosen.packages}:{}),total:chosen.total,
   status,quickReport:true,...(chosen.unpriced.length?{unpriced:chosen.unpriced}:{}),...(sampleLabel.trim()?{sampleLabel:sampleLabel.trim()}:{}),createdAt:at,
   results,reportNotes:typeof b.notes==='string'?b.notes.trim():'',submittedAt:at,submittedBy:actor,...(b.verify?{verifiedAt:at,verifiedBy:actor}:{}),
   history:[{status:'Ordered',at,actor},{status:'Collected',at:new Date(collectedMs).toISOString(),actor},{status:'Review',at,actor,action:'Results entered directly'},...(b.verify?[{status:'Verified',at,actor}]:[])]};
  let created:Data;
  try{created=await store.add('orders',tenant,order);}
  catch(e:any){if(e.status!==409)throw e;const o=await again();if(!o)throw e;res.json(o);return;}
  await tellDoctor(created,b.verify?'results.verified':'results.review');
  res.status(201).json(created);
 });
 app.put('/api/orders/:id/results',async(req,res)=>{const actor=actorOf();
  const order=await find(String(req.params.id));
  if(order.status!=='Processing')fail('Results can only be submitted while an order is processing.',409);
  if(order.sampleTracking&&!(await allSamplesCollected(store,tenant,order)))fail('Every investigation needs a collected sample that has not been rejected before results can be submitted.',409);
  const results=validateResults(req.body?.results,order),at=new Date().toISOString();
  // Optional notes printed under the results on the report.
  const notes=req.body?.notes;
  if(notes!==undefined&&notes!==null&&(typeof notes!=='string'||notes.trim().length>500))fail('Report notes must be text of up to 500 characters.');
  const updated=await store.update('orders',tenant,order.id,{results,reportNotes:typeof notes==='string'?notes.trim():'',status:'Review',submittedAt:at,submittedBy:actor,history:[...order.history,{status:'Review',at,actor}]},'Processing');
  if(!updated)changed();await tellDoctor(updated!,'results.review');res.json(updated);
 });
 app.post('/api/orders/:id/verify',async(req,res)=>{const actor=actorOf();
  const order=await find(String(req.params.id));
  if(order.status!=='Review'||!order.results?.length)fail('Only submitted results awaiting review can be verified.',409);
  const at=new Date().toISOString();
  const updated=await store.update('orders',tenant,order.id,{status:'Verified',verifiedAt:at,verifiedBy:actor,history:[...order.history,{status:'Verified',at,actor}]},'Review');
  if(!updated)changed();await tellDoctor(updated!,'results.verified');res.json(updated);
 });
 // Review -> Processing. The submitted values are kept in the history event so the
 // correction leaves an audit trail; they also stay on the order to prefill re-entry.
 app.post('/api/orders/:id/return',async(req,res)=>{const actor=actorOf();
  const order=await find(String(req.params.id));
  if(order.status!=='Review'||!order.results?.length)fail('Only submitted results awaiting review can be returned for correction.',409);
  const reason=validateReason(req.body?.reason),at=new Date().toISOString();
  const updated=await store.update('orders',tenant,order.id,{status:'Processing',lastReturn:{reason,at,actor},history:[...order.history,{status:'Processing',action:'Returned for correction',reason,at,actor,results:order.results}]},'Review');
  if(!updated)changed();res.json(updated);
 });
}
