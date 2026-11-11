import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional catalog entries and prices used only for tests.
const item={code:'demo-panel',name:'Demo Panel',department:'Demo Department',sample:'Demo sample',price:800,tat:'6 hours'};
let app:any,store:MemoryStore,cookie:any;
beforeEach(async()=>{
 store=new MemoryStore();
 app=createApp(store,{email:'admin@example.test',password:'Testing-password-123',tenant:'lab-a'});
 cookie=(await request(app).post('/api/login').send({email:'admin@example.test',password:'Testing-password-123'})).headers['set-cookie'];
});
const add=(body:object)=>request(app).post('/api/catalog').set('Cookie',cookie).send(body);
const edit=(id:string,body:object)=>request(app).patch('/api/catalog/'+id).set('Cookie',cookie).send(body);
const list=()=>request(app).get('/api/catalog').set('Cookie',cookie);
async function patientId(){return (await request(app).post('/api/patients').set('Cookie',cookie).send({name:'Example Patient',phone:'03001234567',age:32,sex:'Female'})).body.id;}

describe('catalog administration',()=>{
 it('requires a signed-in administrator',async()=>{
  expect((await request(app).get('/api/catalog')).status).toBe(401);
  expect((await request(app).post('/api/catalog').send(item)).status).toBe(401);
  expect((await request(app).patch('/api/catalog/demo-panel').send({price:1})).status).toBe(401);
 });

 it('starts empty instead of inventing tests or prices',async()=>{
  expect((await list()).body).toEqual([]);
 });

 it('creates tests with normalized codes and rejects duplicate codes or names',async()=>{
  const created=await add({...item,code:'  Demo-Panel '});
  expect(created.status).toBe(201);
  expect(created.body).toMatchObject({id:'demo-panel',name:'Demo Panel',price:800,active:true,updatedBy:'admin@example.test'});
  expect((await list()).body.map((t:any)=>t.id)).toEqual(['demo-panel']);
  expect((await add(item)).status).toBe(409);
  expect((await add({...item,code:'other-code',name:'  demo panel '})).status).toBe(409);
 });

 it('validates price on the server',async()=>{
  for(const price of [-1,0,1.5,'800',null,undefined,1_000_001,Number.MAX_SAFE_INTEGER])expect((await add({...item,price})).status).toBe(400);
  expect((await add({...item,code:'min-price',name:'Minimum',price:1})).status).toBe(201);
  expect((await add({...item,code:'max-price',name:'Maximum',price:1_000_000})).status).toBe(201);
  expect((await edit('min-price',{price:-5})).status).toBe(400);
  expect((await edit('min-price',{price:2.5})).status).toBe(400);
  expect((await list()).body.find((t:any)=>t.id==='min-price').price).toBe(1);
 });

 it('rejects malformed fields and unknown properties',async()=>{
  const invalid=[{...item,code:'x'},{...item,code:'bad code!'},{...item,name:'A'},{...item,department:''},{...item,sample:7},{...item,tat:'x'.repeat(41)},{...item,extra:true},{...item,active:'yes'}];
  for(const body of invalid)expect((await add(body)).status).toBe(400);
  await add(item);
  for(const body of [{},{code:'renamed'},{id:'renamed'},{active:'no'},{name:' '},{history:[]}])expect((await edit('demo-panel',body)).status).toBe(400);
  expect((await edit('missing',{price:10})).status).toBe(404);
 });

 it('edits details, records price changes and keeps codes immutable',async()=>{
  await add(item);
  const updated=await edit('demo-panel',{name:'Demo Panel v2',price:950});
  expect(updated.status).toBe(200);
  expect(updated.body).toMatchObject({id:'demo-panel',name:'Demo Panel v2',price:950});
  expect(updated.body.history.at(-1)).toMatchObject({actor:'admin@example.test',changes:{price:{from:800,to:950},name:{from:'Demo Panel',to:'Demo Panel v2'}}});
  await add({...item,code:'second',name:'Second'});
  expect((await edit('second',{name:'demo panel V2'})).status).toBe(409);
 });

 it('cannot see or change another organization\'s catalog',async()=>{
  await store.add('catalog','lab-b',{id:'foreign',name:'Foreign',department:'D',sample:'S',price:5,tat:'1 day',active:true,history:[]});
  expect((await list()).body).toEqual([]);
  expect((await edit('foreign',{price:6})).status).toBe(404);
  expect((await store.list('catalog','lab-b'))[0].price).toBe(5);
 });
});

describe('catalog and orders',()=>{
 it('prices new orders from the current catalog and blocks inactive tests',async()=>{
  await add(item);await add({...item,code:'second',name:'Second',price:350});
  const pid=await patientId();
  await edit('second',{active:false});
  const blocked=await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:pid,testIds:['demo-panel','second']});
  expect(blocked.status).toBe(400);
  expect(blocked.body.error).toMatch(/inactive/i);
  await edit('second',{active:true});
  const order=await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:pid,testIds:['demo-panel','second']});
  expect(order.status).toBe(201);expect(order.body.total).toBe(1150);
 });

 it('keeps historical order snapshots when tests are edited or deactivated',async()=>{
  await add(item);
  const pid=await patientId();
  const order=(await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:pid,testIds:['demo-panel']})).body;
  expect(order.tests).toEqual([{id:'demo-panel',name:'Demo Panel',department:'Demo Department',sample:'Demo sample',price:800,tat:'6 hours'}]);
  await edit('demo-panel',{name:'Renamed panel',price:1200,sample:'Other sample'});
  await edit('demo-panel',{active:false});
  const stored=(await request(app).get('/api/orders').set('Cookie',cookie)).body.find((o:any)=>o.id===order.id);
  expect(stored.tests).toEqual(order.tests);
  expect(stored.total).toBe(800);
  // Existing orders still move through the workflow after their test is deactivated.
  const collected=await request(app).post('/api/samples/'+order.sampleIds[0]+'/collect').set('Cookie',cookie).send({});
  expect(collected.status).toBe(200);
  expect(collected.body).toMatchObject({sample:{sampleType:'Demo sample'},order:{status:'Collected'}});
  expect((await request(app).patch('/api/orders/'+order.id).set('Cookie',cookie).send({status:'Processing'})).status).toBe(200);
 });
});

it('rejects duplicate ids in the in-memory store like the MongoDB unique index',async()=>{
 const s=new MemoryStore();
 await s.add('catalog','t',{id:'a'});
 await expect(s.add('catalog','t',{id:'a'})).rejects.toMatchObject({status:409});
 await expect(s.add('catalog','other',{id:'a'})).resolves.toMatchObject({id:'a'});
});
