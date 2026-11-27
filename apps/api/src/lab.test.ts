import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people, prices and fees used only for tests. The starter list itself has no prices.
const PW='Testing-password-123';
let store:MemoryStore,app:any,cookie:any;
const call=(method:'get'|'post'|'put'|'patch',path:string,body?:object,c=cookie)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const loginAs=async(email:string,password=PW)=>(await request(app).post('/api/login').send({email,password})).headers['set-cookie'];
async function staff(role:string,email:string){await call('post','users',{name:'Example '+role,email,role,password:PW});return loginAs(email);}
const patient=async(extra:object={})=>(await call('post','patients',{name:'Example Patient',age:30,sex:'Female',...extra})).body;

function start(builtInStarter:boolean){
 store=new MemoryStore();
 app=createApp(store,{email:'admin@lab.test',password:PW,tenant:'lab',builtInStarter});
}

describe('starter test list and packages',()=>{
 beforeEach(async()=>{start(true);cookie=await loginAs('admin@lab.test');});

 it('loads the 26 tests, 3 report-template tests and 7 packages once, without prices; clinical values only in editable report templates',async()=>{
  const [a,b]=await Promise.all([call('get','catalog'),call('get','lab-packages')]);
  expect(a.body).toHaveLength(29);expect(b.body).toHaveLength(7);
  expect(a.body.every((x:any)=>x.price===null&&x.sample==='Not set'&&x.tat==='Not set'&&x.active)).toBe(true);
  expect(JSON.stringify(a.body.map(({template,...x}:any)=>x))).not.toMatch(/low|high|range|unit/i);
  const lft=b.body.find((p:any)=>p.id==='lft');
  expect(lft).toMatchObject({price:null,testIds:['bilirubin-total','bilirubin-direct','alt-sgpt','ast-sgot']});
  expect((await call('get','catalog')).body).toHaveLength(29);
 });

 it('reuses tests a clinic already has and keeps their prices',async()=>{
  start(true);
  // A clinic that set up its own CBC before the list existed (starter list is switched off for that step).
  const before=createApp(store,{email:'admin@lab.test',password:PW,tenant:'lab',builtInStarter:false});
  const c=(await request(before).post('/api/login').send({email:'admin@lab.test',password:PW})).headers['set-cookie'];
  await request(before).post('/api/catalog').set('Cookie',c).send({code:'blood-count',name:'Complete Blood Count',department:'Haematology',sample:'Example sample',price:700,tat:'2 hours'});
  app=createApp(store,{email:'admin@lab.test',password:PW,tenant:'lab',builtInStarter:true});
  cookie=await loginAs('admin@lab.test');
  const catalog=(await call('get','catalog')).body;
  expect(catalog).toHaveLength(29);
  expect(catalog.find((x:any)=>x.id==='blood-count').price).toBe(700);
  // The clinic's own CBC gets the CBC report template too.
  expect(catalog.find((x:any)=>x.id==='blood-count').template.title).toBe('Complete Blood Count (CBC)');
  expect((await call('get','lab-packages')).body.find((p:any)=>p.id==='mp-cbc').testIds).toEqual(['malaria-parasite','blood-count']);
 });

 it('orders packages at their own price, charging each test once',async()=>{
  const p=await patient();
  expect((await call('post','orders',{patientId:p.id,testIds:['urea']})).body.error).toMatch(/Set a price/);
  expect((await call('post','orders',{patientId:p.id,packageIds:['rft']})).body.error).toMatch(/Set a price for RFT/);
  await call('patch','lab-packages/rft',{price:900});
  await call('patch','lab-packages/mp-cbc',{price:600});
  await call('patch','lab-packages/dengue-ns1-cbc',{price:1500});
  await call('patch','catalog/urea',{price:400});
  await call('patch','catalog/uric-acid',{price:350});
  // Urea is inside RFT, so it is not charged again; CBC is in two packages but run once.
  const order=(await call('post','orders',{patientId:p.id,testIds:['urea','uric-acid'],packageIds:['rft','mp-cbc','dengue-ns1-cbc']})).body;
  expect(order.total).toBe(900+600+1500+350);
  expect(order.tests.map((x:any)=>x.id).sort()).toEqual(['cbc','creatinine','dengue-ns1','malaria-parasite','urea','uric-acid']);
  expect(order.tests.find((x:any)=>x.id==='urea')).toMatchObject({price:0,packageId:'rft'});
  expect(order.packages.map((x:any)=>x.name)).toEqual(['RFT (Renal Function Test)','MP + CBC','Dengue NS1 + CBC']);
  expect(order.sampleIds).toHaveLength(6);
  expect((await call('post','orders',{patientId:p.id,packageIds:['rft','rft']})).status).toBe(400);
  expect((await call('post','orders',{patientId:p.id,packageIds:['nope']})).status).toBe(400);
 });

 it('lets administrators manage packages and other roles only view them',async()=>{
  expect((await call('post','lab-packages',{name:'Example panel',price:1200,testIds:['urea','urea']})).status).toBe(400);
  expect((await call('post','lab-packages',{name:'Example panel',testIds:['not-a-test']})).status).toBe(400);
  expect((await call('post','lab-packages',{name:'Lipid profile',testIds:['hdl']})).status).toBe(409);
  const made=(await call('post','lab-packages',{name:'Example panel',price:1200,testIds:['urea','hdl']})).body;
  expect(made).toMatchObject({price:1200,testIds:['urea','hdl'],active:true});
  expect((await call('patch','lab-packages/'+made.id,{price:0})).status).toBe(400);
  expect((await call('patch','lab-packages/'+made.id,{active:false})).body.active).toBe(false);
  const p=await patient();
  expect((await call('post','orders',{patientId:p.id,packageIds:[made.id]})).body.error).toMatch(/inactive/);
  const lab=await staff('lab','lab@lab.test');
  expect((await call('get','lab-packages',undefined,lab)).status).toBe(200);
  expect((await call('post','lab-packages',{name:'Another',testIds:['urea']},lab)).status).toBe(403);
  expect((await call('patch','lab-packages/lft',{price:1},lab)).status).toBe(403);
 });
});

describe('doctor fee',()=>{
 beforeEach(async()=>{start(false);cookie=await loginAs('admin@lab.test');});

 it('bills the fee at registration, shows it in accounting, and voids only unpaid bills',async()=>{
  expect((await call('post','doctors',{name:'Dr Example',fee:-5})).status).toBe(400);
  expect((await call('post','doctors',{name:'Dr Example',fee:10.5})).status).toBe(400);
  const doctor=(await call('post','doctors',{name:'Dr Example',specialty:'Example',fee:800})).body;
  expect(doctor.fee).toBe(800);
  const noFee=(await call('post','doctors',{name:'Dr Example Two'})).body;
  expect(noFee.fee).toBe(0);
  const p=await patient({doctorId:doctor.id});
  expect(p.visit).toMatchObject({total:800,doctorName:'Dr Example',patientName:'Example Patient',status:'Recorded'});
  expect(p.visit.dedupe).toBeUndefined();
  expect((await patient({name:'Example Other',doctorId:noFee.id})).visit).toBeUndefined();
  // A second click within the same minute returns the same bill.
  const again=(await call('post',`patients/${p.id}/visits`,{})).body;
  expect(again.id).toBe(p.visit.id);
  const today=new Date().toISOString().slice(0,10);
  const summary=(await call('get',`accounting/summary?from=${today}&to=${today}&tzOffset=0`)).body;
  expect(summary.income).toMatchObject({doctor:800,total:800});
  expect(summary.outstanding.items[0]).toMatchObject({sourceType:'visit',number:p.visit.number,due:800});
  expect((await call('post','payments',{sourceType:'visit',sourceId:p.visit.id,amount:900,method:'Cash'})).status).toBe(400);
  const pay=(await call('post','payments',{sourceType:'visit',sourceId:p.visit.id,amount:800,method:'Cash'})).body;
  expect((await call('get',`patients/${p.id}/visits`)).body[0].paid).toBe(800);
  expect((await call('post',`visits/${p.visit.id}/void`,{reason:'Example reason'})).status).toBe(409);
  await call('post',`payments/${pay.id}/void`,{reason:'Example reason'});
  expect((await call('post',`visits/${p.visit.id}/void`,{reason:'Example reason'})).body.status).toBe('Voided');
  expect((await call('get',`accounting/summary?from=${today}&to=${today}&tzOffset=0`)).body.income.doctor).toBe(0);
  expect((await call('post','payments',{sourceType:'visit',sourceId:p.visit.id,amount:1,method:'Cash'})).status).toBe(404);
 });

 it('shows fees only to billing and managing roles',async()=>{
  const doctor=(await call('post','doctors',{name:'Dr Example',fee:500})).body;
  const reception=await staff('reception','desk@lab.test'),lab=await staff('lab','lab@lab.test');
  expect((await call('get','doctors',undefined,reception)).body[0].fee).toBe(500);
  expect((await call('get','doctors',undefined,lab)).body[0]).not.toHaveProperty('fee');
  const p=await patient({doctorId:doctor.id});
  expect((await call('post',`patients/${p.id}/visits`,{},lab)).status).toBe(403);
  expect((await call('get',`patients/${p.id}/visits`,undefined,lab)).status).toBe(403);
  expect((await call('post',`visits/${p.visit.id}/void`,{reason:'Example reason'},reception)).status).toBe(403);
  expect((await call('get',`patients/${p.id}/visits`,undefined,reception)).body).toHaveLength(1);
 });
});
