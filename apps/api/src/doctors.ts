import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store } from './store.js';
import { can, currentUser } from './access.js';

// Doctors are records the administrator manages; they do not have their own sign-in yet.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const FIELDS=['name','specialty','phone','fee','active'] as const;
const MAX_FEE=1_000_000;
const PHONE=/^\+?[0-9]{10,15}$/;
const validators:Record<typeof FIELDS[number],(v:unknown)=>unknown>={
 name:v=>{if(typeof v!=='string'||v.trim().length<2||v.trim().length>100)fail('Doctor name must be 2–100 characters.');return v.trim();},
 specialty:v=>{if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||v.trim().length>60)fail('Specialty must be up to 60 characters.');return v.trim();},
 phone:v=>{if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||!PHONE.test(v))fail('Phone must be 10–15 digits, optionally starting with +.');return v;},
 // Whole rupees per patient; 0 or empty means no fee is billed.
 fee:v=>{if(v===undefined||v===null||v==='')return 0;if(typeof v!=='number'||!Number.isInteger(v)||v<0||v>MAX_FEE)fail('Doctor fee must be a whole number of rupees from 0 to 1,000,000.');return v;},
 active:v=>{if(typeof v!=='boolean')fail('Active must be true or false.');return v;}
};
const sameName=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();

/** Returns a valid doctor ID for a patient (or null for none). Only active doctors of this organization can be assigned. */
export async function resolveDoctorId(store:Store,tenant:string,value:unknown){
 if(value===undefined||value===null||value==='')return null;
 const doctor=typeof value==='string'?(await store.list('doctors',tenant)).find(d=>d.id===value):undefined;
 if(!doctor||!doctor.active)fail('Choose an active doctor from the list.');
 return doctor.id as string;
}

export function registerDoctors(app:Express,store:Store,tenant:string,actorOf:()=>string){
 // Fees are shown to staff who bill or manage doctors, not to every role that sees the doctor list.
 app.get('/api/doctors',async(_req,res)=>{
  const u=currentUser(),showFee=can(u,'payments.view')||can(u,'doctors.manage');
  res.json((await store.list('doctors',tenant)).sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(({fee,...d})=>showFee?{...d,fee:fee??0}:d));
 });

 app.post('/api/doctors',async(req,res)=>{const actor=actorOf();
  const body=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(body).filter(k=>!(FIELDS as readonly string[]).includes(k)||k==='active');
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const doctor={name:validators.name(body.name) as string,specialty:validators.specialty(body.specialty),phone:validators.phone(body.phone),fee:validators.fee(body.fee)};
  if((await store.list('doctors',tenant)).some(d=>sameName(d.name,doctor.name)))fail('A doctor with this name already exists.',409);
  const at=new Date().toISOString();
  res.status(201).json(await store.add('doctors',tenant,{id:randomUUID(),...doctor,active:true,createdAt:at,updatedAt:at,updatedBy:actor}));
 });

 app.patch('/api/doctors/:id',async(req,res)=>{const actor=actorOf();
  const body=req.body&&typeof req.body==='object'?req.body:{};
  const keys=Object.keys(body);
  if(!keys.length)fail('Send at least one field to change.');
  const unknown=keys.filter(k=>!(FIELDS as readonly string[]).includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const values=Object.fromEntries(keys.map(k=>[k,validators[k as typeof FIELDS[number]](body[k])]));
  const doctors=await store.list('doctors',tenant),doctor=doctors.find(d=>d.id===String(req.params.id));
  if(!doctor)fail('Doctor not found.',404);
  if(typeof values.name==='string'&&doctors.some(d=>d.id!==doctor.id&&sameName(d.name,values.name as string)))fail('A doctor with this name already exists.',409);
  res.json(await store.update('doctors',tenant,doctor.id,{...values,updatedAt:new Date().toISOString(),updatedBy:actor}));
 });
}
