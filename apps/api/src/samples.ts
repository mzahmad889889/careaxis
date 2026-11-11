import type { Express } from 'express';
import { randomBytes } from 'node:crypto';
import type { Store, Data } from './store.js';

// One sample record per ordered investigation. Identifiers are random and carry no
// patient, order or test information; they are never changed after creation.
const ALPHABET='0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O or U
export const SAMPLE_ID=/^SMP-[0-9A-HJKMNP-TV-Z]{10}$/;
export function newSampleId(){return 'SMP-'+[...randomBytes(10)].map(b=>ALPHABET[b&31]).join('');}

function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
function normalizeId(raw:unknown){
 const id=String(raw??'').trim().toUpperCase();
 if(!SAMPLE_ID.test(id))fail('Enter a valid sample ID, for example SMP-7K3M9Q2XRT.');
 return id;
}

/** Creates the pending sample records for a new order and returns their IDs in test order. */
export async function createSamples(store:Store,tenant:string,orderId:string,tests:Record<string,any>[],at:string){
 const ids:string[]=[];
 for(const test of tests){
  for(let attempt=1;;attempt++){
   const id=newSampleId();
   try{await store.add('samples',tenant,{id,orderId,testId:test.id,testName:test.name,sampleType:test.sample,status:'Pending',attempt:1,createdAt:at,collectedAt:null,collectedBy:null});ids.push(id);break;}
   catch(e:any){if(e.status!==409||attempt>=3)throw e;}
  }
 }
 return ids;
}

// All samples of an order, including rejected ones, grouped by test and then by attempt.
const samplesForOrder=async(store:Store,tenant:string,order:Data)=>{
 if(!order.sampleTracking)return [];
 const testIndex=(s:Data)=>order.tests.findIndex((t:Data)=>t.id===s.testId);
 return (await store.list('samples',tenant)).filter(s=>s.orderId===order.id)
  .sort((a,b)=>testIndex(a)-testIndex(b)||(a.attempt||1)-(b.attempt||1));
};

/** True only when every ordered test has a non-rejected sample and all of those are collected. */
export async function allSamplesCollected(store:Store,tenant:string,order:Data){
 const active=(await samplesForOrder(store,tenant,order)).filter(s=>s.status!=='Rejected');
 return order.tests.every((t:Data)=>active.some(s=>s.testId===t.id))&&active.every(s=>s.status==='Collected');
}

// Operational rejection categories only; they describe the specimen, not the patient.
export const REJECTION_CATEGORIES=['Insufficient volume','Wrong container','Labelling error','Damaged or leaking','Delayed transport','Other'];
function validateRejection(body:any){
 const category=body?.category,reason=body?.reason;
 if(!REJECTION_CATEGORIES.includes(category))fail(`Choose a rejection category: ${REJECTION_CATEGORIES.join(', ')}.`);
 if(typeof reason!=='string'||!reason.trim()||reason.trim().length>300)fail('Describe why the sample is rejected (up to 300 characters).');
 return {category:category as string,reason:reason.trim()};
}

export function registerSamples(app:Express,store:Store,tenant:string,actor:string){
 const findOrder=async(id:string)=>(await store.list('orders',tenant)).find(o=>o.id===id);
 const findSample=async(raw:unknown)=>{
  const id=normalizeId(raw),sample=(await store.list('samples',tenant)).find(s=>s.id===id);
  if(!sample)fail('No sample with this ID was found in this workspace.',404);
  const order=await findOrder(sample.orderId);
  if(!order)fail('The order for this sample was not found.',404);
  return {sample,order};
 };
 const summary=(o:Data)=>({id:o.id,number:o.number,patientName:o.patientName,status:o.status});

 app.get('/api/orders/:id/samples',async(req,res)=>{
  const order=await findOrder(String(req.params.id));
  if(!order)fail('Order not found.',404);
  res.json(await samplesForOrder(store,tenant,order));
 });

 app.get('/api/samples/:sampleId',async(req,res)=>{
  const {sample,order}=await findSample(req.params.sampleId);
  res.json({sample,order:summary(order)});
 });

 // The request body is ignored: only the signed-in actor and server time are recorded.
 app.post('/api/samples/:sampleId/collect',async(req,res)=>{
  const {sample,order}=await findSample(req.params.sampleId);
  if(!order.sampleTracking||order.status!=='Ordered')fail('This order is no longer awaiting sample collection.',409);
  if(sample.status==='Rejected')fail(`This sample was rejected. Collect the replacement sample ${sample.replacedBy} instead.`,409);
  if(sample.status==='Collected')fail(`This sample was already collected by ${sample.collectedBy}.`,409);
  const at=new Date().toISOString();
  const collected=await store.update('samples',tenant,sample.id,{status:'Collected',collectedAt:at,collectedBy:actor},'Pending');
  if(!collected)fail('This sample was already collected. Refresh to see the latest status.',409);
  // Each collector writes its sample first, then checks the whole set, so the last
  // collection always sees every sample. The status guard lets only one request advance the order.
  let latest=(await findOrder(order.id))!;
  if(latest.status==='Ordered'&&await allSamplesCollected(store,tenant,latest)){
   latest=(await store.update('orders',tenant,order.id,{status:'Collected',history:[...latest.history,{status:'Collected',at,actor,action:'All samples collected'}]},'Ordered'))||(await findOrder(order.id))!;
  }
  res.json({sample:collected,order:latest});
 });

 // Rejects a collected sample and issues a replacement with a new ID. The rejected record is
 // kept unchanged apart from its rejection details. Only server time and the signed-in actor are recorded.
 app.post('/api/samples/:sampleId/reject',async(req,res)=>{
  const {category,reason}=validateRejection(req.body);
  const {sample,order}=await findSample(req.params.sampleId);
  if(!order.sampleTracking)fail('This order was created before sample tracking.',409);
  if(sample.status==='Rejected')fail(`This sample was already rejected. Its replacement is ${sample.replacedBy}.`,409);
  if(sample.status!=='Collected')fail('Only collected samples can be rejected.',409);
  const recollectable=['Ordered','Collected','Processing'];
  if(!recollectable.includes(order.status))fail(order.status==='Verified'?'This report is verified and locked; its samples cannot be rejected.':'Results were submitted for this order. Return them for correction before rejecting a sample.',409);
  const at=new Date().toISOString(),replacementId=newSampleId();

  // 1. Move the order back to collection first, so results cannot be submitted while the
  //    sample is being rejected. Results kept from a correction round are cleared, with a copy in history.
  let current=order;
  for(let attempt=0;current.status!=='Ordered';attempt++){
   if(attempt>=3||!['Collected','Processing'].includes(current.status))fail('This order changed. Refresh before continuing.',409);
   const cleared=current.results?.length?{results:null}:{};
   const event={status:'Ordered',action:'Sample rejected — recollection requested',sampleId:sample.id,at,actor,...(current.results?.length?{clearedResults:current.results}:{})};
   current=(await store.update('orders',tenant,order.id,{status:'Ordered',...cleared,history:[...current.history,event]},current.status))||(await findOrder(order.id))!;
  }

  // 2. Reject atomically: only one of several simultaneous requests can win.
  const rejected=await store.update('samples',tenant,sample.id,{status:'Rejected',rejectedAt:at,rejectedBy:actor,rejectionCategory:category,rejectionReason:reason,replacedBy:replacementId},'Collected');
  if(!rejected)fail('This sample was already rejected. Refresh to see its replacement.',409);

  // 3. Issue the replacement for the same investigation and sample type.
  const replacement={id:replacementId,orderId:order.id,testId:sample.testId,testName:sample.testName,sampleType:sample.sampleType,status:'Pending',attempt:(sample.attempt||1)+1,replaces:sample.id,createdAt:at,collectedAt:null,collectedBy:null};
  await store.add('samples',tenant,replacement);
  res.json({rejected,replacement,order:current});
 });
}
