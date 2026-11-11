import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional catalog entries, identities and values used only for tests.
let store:MemoryStore,app:any,cookie:any;
async function signIn(tenant:string){
 const a=createApp(store,{email:`admin@${tenant}.test`,password:'Testing-password-123',tenant});
 const c=(await request(a).post('/api/login').send({email:`admin@${tenant}.test`,password:'Testing-password-123'})).headers['set-cookie'];
 return {a,c};
}
const reason={category:'Insufficient volume',reason:'Container under-filled at receipt'};
const samplesOf=(orderId:string)=>request(app).get(`/api/orders/${orderId}/samples`).set('Cookie',cookie);
const collect=(id:string)=>request(app).post(`/api/samples/${id}/collect`).set('Cookie',cookie).send({});
const reject=(id:string,body:object=reason,a=app,c=cookie)=>request(a).post(`/api/samples/${id}/reject`).set('Cookie',c).send(body);
const advance=(orderId:string,status:string)=>request(app).patch('/api/orders/'+orderId).set('Cookie',cookie).send({status});
const getOrder=async(id:string)=>(await request(app).get('/api/orders').set('Cookie',cookie)).body.find((o:any)=>o.id===id);

async function newOrder(testIds=['tube-a','tube-b']){
 const pid=(await request(app).post('/api/patients').set('Cookie',cookie).send({name:'Example Patient',phone:'03001234567',age:30,sex:'Female'})).body.id
  ??(await request(app).get('/api/patients').set('Cookie',cookie)).body[0].id;
 const res=await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:pid,testIds});
 expect(res.status).toBe(201);return res.body;
}
async function collectedOrder(testIds?:string[]){
 const order=await newOrder(testIds);
 for(const id of order.sampleIds)expect((await collect(id)).status).toBe(200);
 expect((await getOrder(order.id)).status).toBe('Collected');
 return order;
}

beforeEach(async()=>{
 store=new MemoryStore();
 ({a:app,c:cookie}=await signIn('lab-a'));
 for(const [code,sample] of [['tube-a','Demo sample A'],['tube-b','Demo sample B']])
  await request(app).post('/api/catalog').set('Cookie',cookie).send({code,name:'Demo '+code,department:'Demo',sample,price:100,tat:'1 hour'});
});

describe('sample rejection',()=>{
 it('validates the rejection request and only rejects collected samples',async()=>{
  const order=await newOrder();
  const [a]=order.sampleIds;
  expect((await reject(a)).status).toBe(409);
  await collect(a);
  for(const body of [{},{category:'Insufficient volume'},{reason:'Missing category'},{category:'Clinically abnormal',reason:'Not an allowed category'},{...reason,reason:'  '},{...reason,reason:'x'.repeat(301)},{...reason,reason:42}])
   expect((await reject(a,body)).status).toBe(400);
  expect((await reject('SMP-0000000000')).status).toBe(404);
  expect((await reject('bad id')).status).toBe(400);
  expect((await request(app).post(`/api/samples/${a}/reject`).send(reason)).status).toBe(401);
 });

 it('keeps the rejected record, issues a linked replacement and sends the order back to collection',async()=>{
  const order=await collectedOrder();
  const [a,b]=order.sampleIds;
  const res=await reject(a,{...reason,reason:'  Container under-filled at receipt  ',status:'Pending',rejectedBy:'someone else'});
  expect(res.status).toBe(200);
  const {rejected,replacement}=res.body;
  expect(rejected).toMatchObject({id:a,status:'Rejected',rejectionCategory:'Insufficient volume',rejectionReason:'Container under-filled at receipt',rejectedBy:'admin@lab-a.test',replacedBy:replacement.id,collectedBy:'admin@lab-a.test'});
  expect(Date.parse(rejected.rejectedAt)).not.toBeNaN();
  expect(replacement).toMatchObject({orderId:order.id,testId:'tube-a',sampleType:'Demo sample A',status:'Pending',replaces:a,attempt:2,collectedAt:null});
  expect(replacement.id).toMatch(/^SMP-[0-9A-HJKMNP-TV-Z]{10}$/);
  expect(replacement.id).not.toBe(a);
  expect(res.body.order.status).toBe('Ordered');
  // The order entry names the sample; category, reason and replacement live on the sample record.
  expect(res.body.order.history.at(-1)).toMatchObject({status:'Ordered',action:'Sample rejected — recollection requested',sampleId:a,actor:'admin@lab-a.test'});

  const samples=(await samplesOf(order.id)).body;
  expect(samples.map((s:any)=>[s.id,s.status])).toEqual([[a,'Rejected'],[replacement.id,'Pending'],[b,'Collected']]);

  // The rejected record is final; the order cannot skip recollection.
  expect((await collect(a)).status).toBe(409);
  expect((await reject(a)).status).toBe(409);
  expect((await advance(order.id,'Collected')).status).toBe(409);

  const recollected=await collect(replacement.id);
  expect(recollected.status).toBe(200);
  expect(recollected.body.order.status).toBe('Collected');
  expect((await advance(order.id,'Processing')).status).toBe(200);
 });

 it('rejects a sample while other samples are still pending without changing the order stage',async()=>{
  const order=await newOrder();
  await collect(order.sampleIds[0]);
  const res=await reject(order.sampleIds[0]);
  expect(res.status).toBe(200);
  expect(res.body.order.status).toBe('Ordered');
  expect(res.body.order.history).toHaveLength(1);
 });

 it('clears results kept from a correction round and blocks rejection once results are submitted',async()=>{
  const order=await collectedOrder(['tube-a']);
  await advance(order.id,'Processing');
  const results=[{testId:'tube-a',parameter:'Demo measurement',type:'numeric',value:5,unit:null,low:null,high:null}];
  expect((await request(app).put(`/api/orders/${order.id}/results`).set('Cookie',cookie).send({results})).status).toBe(200);
  expect((await reject(order.sampleIds[0])).status).toBe(409);
  expect((await request(app).post(`/api/orders/${order.id}/return`).set('Cookie',cookie).send({reason:'Check sample'})).status).toBe(200);

  const res=await reject(order.sampleIds[0]);
  expect(res.status).toBe(200);
  expect(res.body.order).toMatchObject({status:'Ordered',results:null});
  expect(res.body.order.history.at(-1).clearedResults[0]).toMatchObject({parameter:'Demo measurement',value:5});
  expect((await request(app).put(`/api/orders/${order.id}/results`).set('Cookie',cookie).send({results})).status).toBe(409);
 });

 it('cannot reject samples of a verified order',async()=>{
  const order=await collectedOrder(['tube-a']);
  await advance(order.id,'Processing');
  await request(app).put(`/api/orders/${order.id}/results`).set('Cookie',cookie).send({results:[{testId:'tube-a',parameter:'Demo measurement',type:'text',value:'Demo finding'}]});
  await request(app).post(`/api/orders/${order.id}/verify`).set('Cookie',cookie).send({});
  expect((await reject(order.sampleIds[0])).status).toBe(409);
  expect((await samplesOf(order.id)).body).toHaveLength(1);
 });
});

describe('concurrency and isolation',()=>{
 it('creates exactly one replacement when the same sample is rejected twice at once',async()=>{
  const order=await collectedOrder(['tube-a']);
  const responses=await Promise.all([1,2].map(()=>reject(order.sampleIds[0])));
  expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
  const samples=(await samplesOf(order.id)).body;
  expect(samples.map((s:any)=>s.status)).toEqual(['Rejected','Pending']);
  expect((await getOrder(order.id)).status).toBe('Ordered');
 });

 it('handles simultaneous rejection of different samples and recollects both',async()=>{
  const order=await collectedOrder();
  const responses=await Promise.all(order.sampleIds.map((id:string)=>reject(id)));
  expect(responses.map(r=>r.status)).toEqual([200,200]);
  const stored=await getOrder(order.id);
  expect(stored.status).toBe('Ordered');
  const pending=(await samplesOf(order.id)).body.filter((s:any)=>s.status==='Pending');
  expect(pending).toHaveLength(2);
  expect((await collect(pending[0].id)).body.order.status).toBe('Ordered');
  expect((await collect(pending[1].id)).body.order.status).toBe('Collected');
 });

 it('hides and protects samples from another organization',async()=>{
  const order=await collectedOrder(['tube-a']);
  const other=await signIn('lab-b');
  expect((await reject(order.sampleIds[0],reason,other.a,other.c)).status).toBe(404);
  expect((await samplesOf(order.id)).body[0].status).toBe('Collected');
  expect((await getOrder(order.id)).status).toBe('Collected');
 });
});
