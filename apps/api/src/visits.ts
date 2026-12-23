import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { currentBranch, MAIN_BRANCH } from './access.js';
import { toPaisa, toRupees } from './pharmacy.js';

// Doctor fee bills. One is created when a patient is registered with a doctor who has a fee, and for
// each later visit. The doctor's name and fee are copied, so later fee changes never alter a bill.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const publicVisit=({dedupe,...v}:Data)=>v as Data;

/** Creates the fee bill, or returns null when the patient has no active doctor with a fee. */
export async function createVisit(store:Store,tenant:string,patient:Data,actor:string){
 if(!patient.doctorId)return null;
 const doctor=(await store.list('doctors',tenant)).find(d=>d.id===patient.doctorId);
 if(!doctor?.active||!(doctor.fee>0))return null;
 const id=randomUUID(),at=new Date().toISOString();
 // The same patient and doctor within one minute is a double click, not a second visit.
 const dedupe=`${patient.id}:${doctor.id}:${Math.floor(Date.now()/60_000)}${currentBranch()===MAIN_BRANCH?'':':'+currentBranch()}`;
 try{return publicVisit(await store.add('visits',tenant,{id,number:'VIS-'+id.slice(0,8).toUpperCase(),patientId:patient.id,patientName:patient.name,mrn:patient.mrn,doctorId:doctor.id,doctorName:doctor.name,doctorSpecialty:doctor.specialty||'',total:doctor.fee,status:'Recorded',createdAt:at,actor,dedupe}));}
 catch(e:any){
  if(e.status!==409)throw e;
  const same=(await store.list('visits',tenant)).find(v=>v.dedupe===dedupe);
  if(!same)throw e;
  return publicVisit(same);
 }
}

export function registerVisits(app:Express,store:Store,tenant:string,actorOf:()=>string){
 const findPatient=async(id:string)=>{const p=(await store.list('patients',tenant)).find(x=>x.id===id);if(!p)fail('Patient not found.',404);return p;};
 const paidOn=(payments:Data[],id:string)=>payments.filter(p=>p.status==='Recorded'&&p.sourceType==='visit'&&p.sourceId===id).reduce((s,p)=>s+toPaisa(p.amount),0);

 app.get('/api/patients/:id/visits',async(req,res)=>{
  const patient=await findPatient(String(req.params.id)),payments=await store.list('payments',tenant);
  res.json((await store.list('visits',tenant)).filter(v=>v.patientId===patient.id).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))).map(v=>({...publicVisit(v),paid:toRupees(paidOn(payments,v.id))})));
 });
 app.post('/api/patients/:id/visits',async(req,res)=>{
  const patient=await findPatient(String(req.params.id));
  if(patient.archived)fail('This patient is archived. Restore the patient first.');
  if(!patient.doctorId)fail('Assign a doctor to this patient first.');
  const visit=await createVisit(store,tenant,patient,actorOf());
  if(!visit)fail('This doctor is inactive or has no fee set.');
  res.status(201).json({...visit,paid:toRupees(paidOn(await store.list('payments',tenant),visit.id))});
 });
 // A bill made by mistake is voided with a reason. Refund or void its payments first.
 app.post('/api/visits/:id/void',async(req,res)=>{
  const reason=req.body?.reason;
  if(typeof reason!=='string'||reason.trim().length<2||reason.trim().length>200)fail('Reason must be 2–200 characters.');
  const visit=(await store.list('visits',tenant)).find(v=>v.id===String(req.params.id));
  if(!visit)fail('Fee bill not found.',404);
  if(paidOn(await store.list('payments',tenant),visit.id)>0)fail('This bill has payments. Void them first.',409);
  const updated=await store.update('visits',tenant,visit.id,{status:'Voided',voidReason:reason.trim(),voidedAt:new Date().toISOString(),voidedBy:actorOf(),dedupe:null},'Recorded');
  if(!updated)fail('This fee bill is already voided.',409);
  res.json(publicVisit(updated));
 });
}
