import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional catalog entries and identities used only for tests.
const ID=/^SMP-[0-9A-HJKMNP-TV-Z]{10}$/;
let store:MemoryStore,app:any,cookie:any;
async function signIn(tenant:string){
 const a=createApp(store,{email:`admin@${tenant}.test`,password:'Testing-password-123',tenant});
 const c=(await request(a).post('/api/login').send({email:`admin@${tenant}.test`,password:'Testing-password-123'})).headers['set-cookie'];
 return {a,c};
}
async function newOrder(testIds=['tube-a','tube-b','tube-c']){
 const pid=(await request(app).post('/api/patients').set('Cookie',cookie).send({name:'Example Patient '+Math.random().toString(36).slice(2,6),phone:'0300'+String(Math.floor(Math.random()*1e7)).padStart(7,'0'),age:30,sex:'Female'})).body.id;
 const res=await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:pid,testIds});
 expect(res.status).toBe(201);return res.body;
}
const samplesOf=(orderId:string,a=app,c=cookie)=>request(a).get(`/api/orders/${orderId}/samples`).set('Cookie',c);
const collect=(sampleId:string,a=app,c=cookie,body={})=>request(a).post(`/api/samples/${encodeURIComponent(sampleId)}/collect`).set('Cookie',c).send(body);
const lookup=(sampleId:string,a=app,c=cookie)=>request(a).get(`/api/samples/${encodeURIComponent(sampleId)}`).set('Cookie',c);
const advance=(orderId:string,status:string)=>request(app).patch('/api/orders/'+orderId).set('Cookie',cookie).send({status});

beforeEach(async()=>{
 store=new MemoryStore();
 ({a:app,c:cookie}=await signIn('lab-a'));
 // Two tests deliberately share a sample type: they must still get separate samples.
 for(const [code,sample] of [['tube-a','Demo sample A'],['tube-b','Demo sample B'],['tube-c','Demo sample A']])
  expect((await request(app).post('/api/catalog').set('Cookie',cookie).send({code,name:'Demo '+code,department:'Demo',sample,price:100,tat:'1 hour'})).status).toBe(201);
});

describe('sample records',()=>{
 it('creates one pending sample per investigation with opaque immutable IDs and snapshot sample types',async()=>{
  const order=await newOrder();
  expect(order.sampleTracking).toBe(true);
  expect(order.sampleIds).toHaveLength(3);
  const res=await samplesOf(order.id);
  expect(res.status).toBe(200);
  const samples=res.body;
  expect(samples.map((s:any)=>s.id)).toEqual(order.sampleIds);
  expect(new Set(order.sampleIds).size).toBe(3);
  for(const s of samples){
   expect(s.id).toMatch(ID);
   expect(s.id).not.toContain(order.number.slice(4));
   expect(s).toMatchObject({orderId:order.id,status:'Pending',collectedAt:null,collectedBy:null});
  }
  expect(samples.map((s:any)=>[s.testId,s.sampleType])).toEqual([['tube-a','Demo sample A'],['tube-b','Demo sample B'],['tube-c','Demo sample A']]);
  // Later catalog edits do not change sample types already recorded.
  await request(app).patch('/api/catalog/tube-a').set('Cookie',cookie).send({sample:'Changed sample'});
  expect((await samplesOf(order.id)).body[0].sampleType).toBe('Demo sample A');
 });

 it('looks up a scanned identifier, normalising case and whitespace, and rejects malformed input',async()=>{
  const order=await newOrder(['tube-a']);
  const id=order.sampleIds[0];
  const found=await lookup('  '+id.toLowerCase()+' ');
  expect(found.status).toBe(200);
  expect(found.body.sample).toMatchObject({id,testId:'tube-a',status:'Pending'});
  expect(found.body.order).toEqual({id:order.id,number:order.number,patientName:order.patientName,status:'Ordered'});
  expect((await lookup('SMP-0000000000')).status).toBe(404);
  for(const bad of ['x','SMP-123',"SMP-ABC'; DROP",'SMP-'+'A'.repeat(40)])expect((await lookup(bad)).status).toBe(400);
  expect((await request(app).get('/api/samples/'+id)).status).toBe(401);
 });
});

describe('collection and transition guards',()=>{
 it('collects mixed samples one by one and only then moves the order to Collected',async()=>{
  const order=await newOrder();
  const [a,b,c]=order.sampleIds;
  expect((await advance(order.id,'Collected')).status).toBe(409);

  const first=await collect(a,app,cookie,{id:'SMP-HACKED0000',sampleType:'Changed',collectedBy:'someone else'});
  expect(first.status).toBe(200);
  expect(first.body.sample).toMatchObject({id:a,sampleType:'Demo sample A',status:'Collected',collectedBy:'admin@lab-a.test'});
  expect(Date.parse(first.body.sample.collectedAt)).not.toBeNaN();
  expect(first.body.order.status).toBe('Ordered');

  expect((await collect(a)).status).toBe(409);
  expect((await advance(order.id,'Collected')).status).toBe(409);
  expect((await advance(order.id,'Processing')).status).toBe(400);

  expect((await collect(b)).body.order.status).toBe('Ordered');
  const last=await collect(c);
  expect(last.status).toBe(200);
  expect(last.body.order.status).toBe('Collected');
  expect(last.body.order.history.filter((h:any)=>h.status==='Collected')).toHaveLength(1);
  expect((await advance(order.id,'Processing')).status).toBe(200);
  expect((await samplesOf(order.id)).body.every((s:any)=>s.status==='Collected')).toBe(true);
 });

 it('allows only one of two simultaneous collections of the same sample',async()=>{
  const order=await newOrder(['tube-a']);
  const responses=await Promise.all([1,2].map(()=>collect(order.sampleIds[0])));
  expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
 });

 it('moves the order to Collected exactly once when its last samples are collected together',async()=>{
  const order=await newOrder();
  const responses=await Promise.all(order.sampleIds.map((id:string)=>collect(id)));
  expect(responses.map(r=>r.status)).toEqual([200,200,200]);
  const stored=(await request(app).get('/api/orders').set('Cookie',cookie)).body.find((o:any)=>o.id===order.id);
  expect(stored.status).toBe('Collected');
  expect(stored.history.filter((h:any)=>h.status==='Collected')).toHaveLength(1);
 });

 it('keeps the manual collection step for legacy orders created before sample tracking',async()=>{
  await store.add('orders','lab-a',{id:'legacy-1',number:'LAB-LEGACY01',patientName:'Legacy Patient',tests:[{id:'tube-a',name:'Demo tube-a',sample:'Demo sample A'}],status:'Ordered',history:[{status:'Ordered',at:new Date().toISOString()}]});
  expect((await samplesOf('legacy-1')).body).toEqual([]);
  expect((await advance('legacy-1','Collected')).status).toBe(200);
 });
});

describe('tenant isolation',()=>{
 it('hides and protects samples from another organization',async()=>{
  const order=await newOrder(['tube-a']);
  const id=order.sampleIds[0];
  const other=await signIn('lab-b');
  expect((await lookup(id,other.a,other.c)).status).toBe(404);
  expect((await collect(id,other.a,other.c)).status).toBe(404);
  expect((await samplesOf(order.id,other.a,other.c)).status).toBe(404);
  expect((await lookup(id)).body.sample.status).toBe('Pending');
 });
});
