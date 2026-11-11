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
   try{await store.add('samples',tenant,{id,orderId,testId:test.id,testName:test.name,sampleType:test.sample,status:'Pending',createdAt:at,collectedAt:null,collectedBy:null});ids.push(id);break;}
   catch(e:any){if(e.status!==409||attempt>=3)throw e;}
  }
 }
 return ids;
}

const samplesForOrder=async(store:Store,tenant:string,order:Data)=>{
 if(!order.sampleTracking)return [];
 const all=await store.list('samples',tenant);
 return (order.sampleIds as string[]).map(id=>all.find(s=>s.id===id)).filter(Boolean) as Data[];
};

/** True only when every sample listed on the order exists and has been collected. */
export async function allSamplesCollected(store:Store,tenant:string,order:Data){
 const samples=await samplesForOrder(store,tenant,order);
 return samples.length===order.sampleIds.length&&samples.every(s=>s.status==='Collected');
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
}
