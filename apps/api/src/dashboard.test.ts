import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people and amounts used only for tests.
const PW='Testing-password-123';
let store:MemoryStore,app:any,cookie:any;
const call=(method:'get'|'post'|'put',path:string,body?:object,c=cookie)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const loginAs=async(email:string)=>(await request(app).post('/api/login').send({email,password:PW})).headers['set-cookie'];
const today=new Date().toISOString().slice(0,10);
const dash=async(c=cookie)=>(await call('get','dashboard?tzOffset=0',undefined,c)).body;

beforeEach(async()=>{
 store=new MemoryStore();
 app=createApp(store,{email:'admin@dash.test',password:PW,tenant:'dash'});
 cookie=await loginAs('admin@dash.test');
 await call('put','pharmacy/settings',{markup:0});
});

describe('overview charts',()=>{
 it('totals the last 14 days and this month by source',async()=>{
  const p=(await call('post','patients',{name:'Example Patient',age:30,sex:'Male'})).body;
  await call('post','catalog',{code:'example',name:'Example Test',department:'Example',sample:'Example',price:1000,tat:'1 hour'});
  await call('post','orders',{patientId:p.id,testIds:['example']});
  const m=(await call('post','medicines',{name:'Example Syrup',form:'Syrup',price:100,stock:10})).body;
  await call('post','checkout',{patientId:p.id,items:[{medicineId:m.id,quantity:3}],amount:300,method:'Cash'});
  const d=await dash();
  expect(d.range.unit).toBe('day');expect(d.buckets).toHaveLength(14);expect(d.buckets[13].key).toBe(today);
  expect(d.money[13]).toEqual({key:today,billed:1300,received:300});
  expect(d.money.slice(0,13).every((x:any)=>x.billed===0)).toBe(true);
  expect(d.incomeBySource).toEqual([{source:'Lab',amount:1000},{source:'Pharmacy',amount:300},{source:'Doctor fees',amount:0},{source:'Dental',amount:0},{source:'Other charges',amount:0}]);
  expect(d.registrations[13]).toEqual({key:today,count:1});
  expect(d.orderStages[0]).toEqual({stage:'Ordered',count:1});
  expect(d.topMedicines).toEqual([{name:'Example Syrup',quantity:3,amount:300}]);
  expect((await call('get','dashboard?tzOffset=9999')).status).toBe(400);
  // A range in the past has no activity; longer ranges are grouped by week, then by month.
  const old=(await call('get','dashboard?tzOffset=0&from=2026-01-01&to=2026-01-31')).body;
  expect(old.range.unit).toBe('day');expect(old.money.every((x:any)=>x.billed===0)).toBe(true);expect(old.topMedicines).toEqual([]);expect(old.orderStages[0].count).toBe(0);
  const weeks=(await call('get','dashboard?tzOffset=0&from=2026-01-01&to=2026-03-31')).body;
  expect(weeks.range.unit).toBe('week');expect(weeks.buckets[0]).toEqual({key:'2026-01-01',from:'2026-01-01',to:'2026-01-07'});expect(weeks.buckets.at(-1).to).toBe('2026-03-31');
  const year=new Date().getUTCFullYear(),months=(await call('get',`dashboard?tzOffset=0&from=${year}-01-15&to=${today}`)).body;
  if((Date.parse(today)-Date.parse(year+'-01-15'))/86400000>186){expect(months.range.unit).toBe('month');expect(months.buckets[0]).toMatchObject({from:year+'-01-15',to:year+'-01-31'});}
  expect(months.money.reduce((n:number,x:any)=>n+x.billed,0)).toBe(1300);
  for(const q of ['from=2026-02-30&to=2026-03-01','from=2026-03-02&to=2026-03-01','from=2025-01-01&to=2026-03-01','from=x'])expect((await call('get','dashboard?tzOffset=0&'+q)).status,q).toBe(400);
 });

 it('shows each role only its own data',async()=>{
  const doc=(await call('post','users',{name:'Dr Example',email:'doc@dash.test',role:'doctor',password:PW})).body;
  await call('post','users',{name:'Example Lab',email:'lab@dash.test',role:'lab',password:PW});
  await call('post','users',{name:'Example Rx',email:'rx@dash.test',role:'pharmacy',password:PW});
  await call('post','patients',{name:'Example Mine',age:30,sex:'Male',doctorId:doc.doctorId});
  await call('post','patients',{name:'Example Other',age:30,sex:'Male'});
  const docView=await dash(await loginAs('doc@dash.test'));
  expect(docView.registrations[13].count).toBe(1);
  expect(docView.money).toBeUndefined();expect(docView.topMedicines).toBeUndefined();
  const lab=await dash(await loginAs('lab@dash.test'));
  expect(lab.registrations[13].count).toBe(2);expect(lab.orderStages).toBeDefined();expect(lab.money).toBeUndefined();
  const rx=await dash(await loginAs('rx@dash.test'));
  expect(rx.topMedicines).toEqual([]);expect(rx.orderStages).toBeUndefined();expect(rx.money).toBeUndefined();
  expect((await request(app).get('/api/dashboard')).status).toBe(401);
 });
});
