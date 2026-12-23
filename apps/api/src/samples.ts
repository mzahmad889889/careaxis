import type { Express } from 'express';
import { randomBytes } from 'node:crypto';
import type { Store, Data } from './store.js';
import { branchOf } from './branches.js';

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

/**
 * Moves an order back to awaiting collection, starting from `order`. Orders in review or verified
 * are locked and never changed. Results kept from a correction round are cleared, with a copy in history.
 */
async function returnOrderToCollection(store:Store,tenant:string,order:Data,event:Record<string,unknown>){
 let current:Data|undefined=order;
 for(let attempt=0;current&&current.status!=='Ordered';attempt++){
  if(current.status==='Verified')fail('This report is verified and locked; its samples cannot be changed.',409);
  if(current.status==='Review')fail('Results were submitted for this order. Return them for correction before changing its samples.',409);
  if(attempt>=3||current.status!=='Collected'&&current.status!=='Processing')fail('This order changed. Refresh before continuing.',409);
  const kept:unknown[]|null=current.results?.length?current.results:null;
  const changes:Record<string,unknown>={status:'Ordered',...(kept?{results:null}:{}),history:[...current.history,{...event,status:'Ordered',...(kept?{clearedResults:kept}:{})}]};
  current=(await store.update('orders',tenant,order.id,changes,current.status))||(await store.list('orders',tenant)).find(o=>o.id===order.id);
 }
 if(!current)fail('Order not found.',404);
 return current;
}

const isReplacementOf=(candidate:Data|undefined,rejected:Data)=>!!candidate&&candidate.replaces===rejected.id&&candidate.orderId===rejected.orderId;

/**
 * Creates the replacement for a rejected sample if it does not exist yet. The replacement ID is the one
 * stored on the rejected record, so retries, repairs and concurrent requests can never create a second one.
 * The replacement carries the original rejection time and actor; a repair adds who restored it and when.
 */
export async function ensureReplacement(store:Store,tenant:string,rejected:Data,restoredBy?:string){
 const findExisting=async()=>(await store.list('samples',tenant)).find(s=>s.id===rejected.replacedBy);
 const conflict=()=>fail('The replacement ID for this sample is already used by another record. The replacement cannot be issued automatically.',500);
 const existing=await findExisting();
 if(existing){if(isReplacementOf(existing,rejected))return {replacement:existing,created:false};conflict();}
 const replacement={id:rejected.replacedBy,orderId:rejected.orderId,branchId:branchOf(rejected),testId:rejected.testId,testName:rejected.testName,sampleType:rejected.sampleType,status:'Pending',attempt:(rejected.attempt||1)+1,replaces:rejected.id,createdAt:rejected.rejectedAt,requestedBy:rejected.rejectedBy,collectedAt:null,collectedBy:null,...(restoredBy?{restoredAt:new Date().toISOString(),restoredBy}:{})};
 try{await store.add('samples',tenant,replacement);return {replacement,created:true};}
 catch(e:any){
  if(e.status!==409)throw e;
  // Another request created it first: that record is the one replacement.
  const winner=await findExisting();
  if(isReplacementOf(winner,rejected))return {replacement:winner!,created:false};
  return conflict();
 }
}

// A rejection is written in steps across the sample and order records, which the stores cannot
// update in one transaction. The sample is first marked 'Rejecting' (with its reason, actor, time and
// replacement ID); while marked, it counts as not collected, so later completeness checks cannot advance
// the order or accept results. A repair may finish a marker only after this lease, so it never overtakes
// a request that is still running.
export const REJECTION_LEASE_MS=60_000;
const LOCKED=['Review','Verified'];

/**
 * Finishes a rejection whose 'Rejecting' marker is written: moves the order back to collection, confirms
 * it stayed there, marks the sample Rejected and issues the one replacement. The original request
 * (ownsMarker) removes its own marker if it cannot finish; a repair never changes a review/verified order.
 */
async function completeRejection(store:Store,tenant:string,marked:Data,order:Data,{ownsMarker,restoredBy}:{ownsMarker:boolean;restoredBy?:string}){
 const event={action:'Sample rejected — recollection requested',sampleId:marked.id,at:marked.rejectedAt,actor:marked.rejectedBy};
 const findOrder=async()=>(await store.list('orders',tenant)).find(o=>o.id===order.id);
 let current:Data=order;
 try{
  for(let attempt=0;;attempt++){
   current=await returnOrderToCollection(store,tenant,current,event);
   // A status change whose sample check finished before the marker was written can still commit; re-check.
   const latest=await findOrder();
   if(!latest)fail('Order not found.',404);
   if(latest.status==='Ordered'){current=latest;break;}
   if(attempt>=2)fail('This order changed. Refresh before continuing.',409);
   current=latest;
  }
 }catch(e:any){
  if(ownsMarker&&e.status===409){
   const undone=await store.update('samples',tenant,marked.id,{status:'Collected',rejectedAt:null,rejectedBy:null,rejectionCategory:null,rejectionReason:null,replacedBy:null},'Rejecting');
   const now=await findOrder();
   if(undone&&now&&LOCKED.includes(now.status))fail('The order moved on while this sample was being rejected, so the rejection was undone. Refresh and try again.',409);
  }
  throw e;
 }
 // Only one request can turn the marker into Rejected; a concurrent repair of the same marker continues
 // with the record the winner wrote.
 const rejected=await store.update('samples',tenant,marked.id,{status:'Rejected'},'Rejecting')
  ||(await store.list('samples',tenant)).find(s=>s.id===marked.id&&s.status==='Rejected'&&s.replacedBy===marked.replacedBy);
 if(!rejected)fail('This rejection was undone or changed by another request. Refresh to see the sample.',409);
 const {replacement,created}=await ensureReplacement(store,tenant,rejected,restoredBy);
 return {rejected,replacement,created,order:current};
}

export function registerSamples(app:Express,store:Store,tenant:string,actorOf:()=>string){
 const findOrder=async(id:string)=>(await store.list('orders',tenant)).find(o=>o.id===id);
 const findSample=async(raw:unknown)=>{
  const id=normalizeId(raw),sample=(await store.list('samples',tenant)).find(s=>s.id===id);
  if(!sample)fail('No sample with this ID was found in this workspace.',404);
  const order=await findOrder(sample.orderId);
  if(!order)fail('The order for this sample was not found.',404);
  return {sample,order};
 };
 const summary=(o:Data)=>({id:o.id,number:o.number,patientName:o.patientName,status:o.status});

 app.get('/api/orders/:id/samples',async(req,res)=>{const actor=actorOf();
  const order=await findOrder(String(req.params.id));
  if(!order)fail('Order not found.',404);
  res.json(await samplesForOrder(store,tenant,order));
 });

 app.get('/api/samples/:sampleId',async(req,res)=>{const actor=actorOf();
  const {sample,order}=await findSample(req.params.sampleId);
  res.json({sample,order:summary(order)});
 });

 // The request body is ignored: only the signed-in actor and server time are recorded.
 app.post('/api/samples/:sampleId/collect',async(req,res)=>{const actor=actorOf();
  const {sample,order}=await findSample(req.params.sampleId);
  if(!order.sampleTracking||order.status!=='Ordered')fail('This order is no longer awaiting sample collection.',409);
  if(sample.status==='Rejected')fail(`This sample was rejected. Collect the replacement sample ${sample.replacedBy} instead.`,409);
  if(sample.status==='Rejecting')fail('A rejection of this sample is in progress.',409);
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


 // Rejects a collected sample and issues a replacement with a new ID. The rejected record keeps its
 // collection details; only server time and the signed-in actor are recorded with the rejection.
 app.post('/api/samples/:sampleId/reject',async(req,res)=>{const actor=actorOf();
  const {category,reason}=validateRejection(req.body);
  const {sample,order}=await findSample(req.params.sampleId);
  if(!order.sampleTracking)fail('This order was created before sample tracking.',409);
  if(sample.status==='Rejecting')fail('A rejection of this sample is already in progress.',409);
  if(sample.status==='Rejected'){
   const exists=(await store.list('samples',tenant)).some(s=>s.id===sample.replacedBy);
   fail(exists?`This sample was already rejected. Its replacement is ${sample.replacedBy}.`:`This sample was already rejected, but its replacement ${sample.replacedBy} was not created. Use "Issue missing replacement" to restore it.`,409);
  }
  if(sample.status!=='Collected')fail('Only collected samples can be rejected.',409);
  if(order.status==='Verified')fail('This report is verified and locked; its samples cannot be changed.',409);
  if(order.status==='Review')fail('Results were submitted for this order. Return them for correction before changing its samples.',409);
  // 1. Write the marker first: from here on the order cannot be advanced on this sample.
  const marked=await store.update('samples',tenant,sample.id,{status:'Rejecting',rejectedAt:new Date().toISOString(),rejectedBy:actor,rejectionCategory:category,rejectionReason:reason,replacedBy:newSampleId()},'Collected');
  if(!marked)fail('This sample changed while it was being rejected. Refresh to see its status.',409);
  // 2–4. Move the order back, mark Rejected and issue the replacement. A failure here leaves a marker
  //      or a missing replacement that POST /api/samples/:id/replacement completes.
  const {rejected,replacement,order:current}=await completeRejection(store,tenant,marked,order,{ownsMarker:true});
  res.json({rejected,replacement,order:current});
 });

 // Repair path for a rejection that a failure left unfinished. Idempotent and safe to call concurrently;
 // it keeps the original reason, actor and time, issues at most one replacement, and never changes an
 // order in review or verified.
 app.post('/api/samples/:sampleId/replacement',async(req,res)=>{const actor=actorOf();
  const {sample,order}=await findSample(req.params.sampleId);
  if(!order.sampleTracking)fail('This order was created before sample tracking.',409);
  if(sample.status==='Rejecting'){
   if(!(Date.now()-Date.parse(sample.rejectedAt)>=REJECTION_LEASE_MS))fail('A rejection of this sample is still in progress. Try again in a minute.',409);
   const done=await completeRejection(store,tenant,sample,order,{ownsMarker:false,restoredBy:actor});
   res.json({replacement:done.replacement,created:done.created,order:done.order});return;
  }
  if(sample.status!=='Rejected'||!sample.replacedBy)fail('Only rejected samples have a replacement.',409);
  const existing=(await store.list('samples',tenant)).find(s=>s.id===sample.replacedBy);
  if(isReplacementOf(existing,sample)){
   // The replacement exists. If it is still uncollected while the order sits in collected/processing
   // (possible after a late status change), return the order to collection so it can be collected.
   const stuck=existing!.status==='Pending'&&(order.status==='Collected'||order.status==='Processing');
   const current=stuck?await returnOrderToCollection(store,tenant,order,{action:'Order returned to collection: replacement sample not yet collected',sampleId:sample.id,at:new Date().toISOString(),actor}):order;
   res.json({replacement:existing,created:false,order:current});return;
  }
  const current=await returnOrderToCollection(store,tenant,order,{action:'Order returned to collection to restore a missing replacement sample',sampleId:sample.id,at:new Date().toISOString(),actor});
  const {replacement,created}=await ensureReplacement(store,tenant,sample,actor);
  res.json({replacement,created,order:current});
 });
}
