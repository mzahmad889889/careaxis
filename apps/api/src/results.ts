import type { Express } from 'express';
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

export function registerResults(app:Express,store:Store,tenant:string,actorOf:()=>string,notifier?:Notifier){
 // Tells the patient's doctor that results are ready for review or verified.
 const tellDoctor=async(order:Data,type:'results.review'|'results.verified')=>{
  if(!notifier)return;
  const patient=(await store.list('patients',tenant)).find(p=>p.id===order.patientId);
  await notifier.toDoctorOf(patient?.doctorId,{type,params:{patientName:order.patientName,orderNumber:order.number},patientId:order.patientId,orderId:order.id});
 };
 const find=async(id:string)=>{const order=(await store.list('orders',tenant)).find(o=>o.id===id);if(!order)fail('Order not found.',404);return order;};
 const changed=()=>fail('This order changed. Refresh before continuing.',409);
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
