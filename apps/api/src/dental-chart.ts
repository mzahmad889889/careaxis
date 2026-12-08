import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { currentUser } from './access.js';
import { dentalDoctorOf } from './dental.js';

// Tooth chart and treatment notes for a dentist's patients, in FDI numbering (11–48 adult, 51–85 milk
// teeth). The patient's dentist and administrators edit; everyone who can see the patient can view.
// Notes are never changed or removed: a correction is a new note.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
export const TOOTH_STATUSES=['Healthy','Decayed','Filled','Crown','Root canal treated','Missing','Implant','Bridge','Needs extraction','Fractured','Under watch'] as const;
const FDI=/^([1-4][1-8]|[5-8][1-5])$/;
export const isTooth=(v:unknown)=>typeof v==='string'&&FDI.test(v);
/** A list of FDI tooth numbers, unique, at most 32. Empty is allowed. */
export function parseTeeth(v:unknown,label='Teeth'){
 if(v===undefined||v===null)return [] as string[];
 if(!Array.isArray(v)||v.length>32||v.some(x=>!isTooth(x))||new Set(v).size!==v.length)fail(`${label} must be different FDI tooth numbers, such as 11, 36 or 85.`);
 return v as string[];
}
const text=(v:unknown,label:string,min:number,max:number)=>{if(v===undefined||v===null)v='';if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);return v.trim();};

export function registerDentalChart(app:Express,store:Store,tenant:string,actorOf:()=>string){
 const context=async(id:string)=>{
  const patient=(await store.list('patients',tenant)).find(p=>p.id===id);if(!patient)fail('Patient not found.',404);
  const dentist=await dentalDoctorOf(store,tenant,patient),u=currentUser();
  const canEdit=!!dentist&&!patient.archived&&(u.role==='admin'||(u.role==='doctor'&&!!u.doctorId&&u.doctorId===patient.doctorId));
  return {patient,dentist,canEdit,u};
 };
 const mustEdit=(c:{dentist?:Data|null;canEdit:boolean;patient:Data})=>{
  if(!c.dentist)fail('The tooth chart is for patients assigned to a dentist.',400);
  if(c.patient.archived)fail('This patient is archived. Restore the patient first.');
  if(!c.canEdit)fail('Only the patient\'s dentist or an administrator can change the dental record.',403);
 };
 const chartOf=async(id:string)=>(await store.list('dentalCharts',tenant)).find(c=>c.id===id)||null;

 app.get('/api/patients/:id/dental',async(req,res)=>{
  const c=await context(String(req.params.id)),chart=await chartOf(c.patient.id);
  const notes=(await store.list('dentalNotes',tenant)).filter(n=>n.patientId===c.patient.id).sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  // Treatments billed with tooth numbers; no prices here.
  const treatments=(await store.list('dentalBills',tenant)).filter(b=>b.patientId===c.patient.id).flatMap(b=>(b.items||[]).map((x:Data)=>({at:b.createdAt,number:b.number,name:x.name,option:x.option||'',quantity:x.quantity,teeth:x.teeth||[],doctorName:b.doctorName}))).sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  res.json({dentist:c.dentist?{id:c.dentist.id,name:c.dentist.name}:null,canEdit:c.canEdit,statuses:TOOTH_STATUSES,teeth:chart?.teeth||{},updatedAt:chart?.updatedAt||null,updatedBy:chart?.updatedBy||null,history:(chart?.history||[]).slice(-100).reverse(),notes,treatments});
 });

 app.put('/api/patients/:id/dental/teeth/:tooth',async(req,res)=>{
  const c=await context(String(req.params.id));mustEdit(c);
  const tooth=String(req.params.tooth);if(!isTooth(tooth))fail('Choose a tooth by its FDI number, such as 11, 36 or 85.');
  const b=req.body&&typeof req.body==='object'?req.body:{};
  if(Object.keys(b).some(k=>!['status','note'].includes(k)))fail('Send the tooth status and an optional note.');
  if(!(TOOTH_STATUSES as readonly string[]).includes(b.status))fail(`Choose a status: ${TOOTH_STATUSES.join(', ')}.`);
  const note=text(b.note,'Tooth note',0,200),at=new Date().toISOString(),actor=actorOf();
  // Several people may change different teeth at once: each save applies to the latest chart.
  for(let attempt=0;attempt<8;attempt++){
   const chart=await chartOf(c.patient.id),teeth={...(chart?.teeth||{})},before=teeth[tooth]||{status:'Healthy',note:''};
   if(b.status==='Healthy'&&!note)delete teeth[tooth];else teeth[tooth]={status:b.status,note,at,by:actor};
   const entry={at,actor,tooth,from:before.status,to:b.status,note};
   if(!chart){
    try{await store.add('dentalCharts',tenant,{id:c.patient.id,patientId:c.patient.id,teeth,rev:1,updatedAt:at,updatedBy:actor,history:[entry]});}catch(e:any){if(e.status===409)continue;throw e;}
   }else if(!(await store.update('dentalCharts',tenant,chart.id,{teeth,rev:(chart.rev||0)+1,updatedAt:at,updatedBy:actor,history:[...(chart.history||[]),entry].slice(-500)},undefined,chart.rev||0)))continue;
   res.json({tooth,status:b.status,note,teeth});return;
  }
  fail('The chart is changing quickly. Please try again.',409);
 });

 app.post('/api/patients/:id/dental/notes',async(req,res)=>{
  const c=await context(String(req.params.id));mustEdit(c);
  const b=req.body&&typeof req.body==='object'?req.body:{};
  if(Object.keys(b).some(k=>!['treatment','teeth','note'].includes(k)))fail('Send the treatment, teeth and note.');
  const note=text(b.note,'Note',2,2000),treatment=text(b.treatment,'Treatment',0,120),teeth=parseTeeth(b.teeth);
  const at=new Date().toISOString();
  res.status(201).json(await store.add('dentalNotes',tenant,{id:randomUUID(),patientId:c.patient.id,doctorId:c.dentist!.id,treatment,teeth,note,at,actor:actorOf(),actorName:c.u.name}));
 });
}
