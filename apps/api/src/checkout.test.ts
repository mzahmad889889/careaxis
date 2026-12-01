import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people, prices and fees used only for tests.
const PW='Testing-password-123';
let store:MemoryStore,app:any,cookie:any;
const call=(method:'get'|'post'|'put'|'patch',path:string,body?:object,c=cookie)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const loginAs=async(email:string)=>(await request(app).post('/api/login').send({email,password:PW})).headers['set-cookie'];
const today=new Date().toISOString().slice(0,10);
const summary=async()=>(await call('get',`accounting/summary?from=${today}&to=${today}&tzOffset=0`)).body;
let patientId:string,visitId:string,orderId:string,medicineId:string;

beforeEach(async()=>{
 store=new MemoryStore();
 app=createApp(store,{email:'admin@desk.test',password:PW,tenant:'desk'});
 cookie=await loginAs('admin@desk.test');
 await call('put','pharmacy/settings',{markup:0});
 const doctor=(await call('post','doctors',{name:'Dr Example',fee:1000})).body;
 const p=(await call('post','patients',{name:'Example Patient',age:30,sex:'Female',doctorId:doctor.id})).body;
 patientId=p.id;visitId=p.visit.id;
 await call('post','catalog',{code:'example-test',name:'Example Test',department:'Example',sample:'Example sample',price:2000,tat:'1 hour'});
 orderId=(await call('post','orders',{patientId,testIds:['example-test']})).body.id;
 medicineId=(await call('post','medicines',{name:'Example Syrup',form:'Syrup',price:150,stock:10})).body.id;
});

describe('patient bills at the counter',()=>{
 it('lists the unpaid doctor fee and lab bills of a patient',async()=>{
  const bills=(await call('get',`patients/${patientId}/bills`)).body;
  expect(bills.map((b:any)=>[b.sourceType,b.label,b.total,b.due])).toEqual([['visit','Doctor fee',1000,1000],['order','Lab tests',2000,2000]]);
  expect(bills[1].detail).toBe('Example Test');
  expect(bills[1].lines).toEqual([{name:'Example Test',price:2000}]);
  expect(JSON.stringify(bills)).not.toMatch(/"source"|"amounts"/);
 });

 it('offers the assigned doctor fee for a new visit and bills it only when chosen',async()=>{
  // The fee billed at registration is recent, so no new visit is offered.
  expect((await call('get',`patients/${patientId}/bills`)).body.some((b:any)=>b.proposed)).toBe(false);
  // A patient assigned to the doctor without a fee bill: the fee is offered.
  const doctorId=(await call('get','doctors')).body[0].id;
  const other=(await call('post','patients',{name:'Another Patient',age:40,sex:'Male'})).body;
  await call('patch',`patients/${other.id}`,{doctorId});
  const offered=(await call('get',`patients/${other.id}/bills`)).body;
  expect(offered).toEqual([expect.objectContaining({sourceType:'visit',id:'new',proposed:true,label:'Doctor fee',total:1000,due:1000,detail:'Dr Example'})]);
  // Not chosen: nothing is billed.
  await call('post','checkout',{patientId:other.id,items:[{medicineId,quantity:1}],amount:150,method:'Cash'});
  expect((await call('get',`patients/${other.id}/visits`)).body).toEqual([]);
  // Chosen with a discount: a fee bill is made and paid.
  const c=(await call('post','checkout',{patientId:other.id,bills:[{sourceType:'visit',id:'new',discountType:'amount',discount:200}],amount:800,method:'Cash'})).body;
  expect(c.bills[0]).toMatchObject({label:'Doctor fee',discount:200,due:800,paidNow:800});
  expect(c.bills[0].number).toMatch(/^VIS-/);
  const visits=(await call('get',`patients/${other.id}/visits`)).body;
  expect(visits).toHaveLength(1);expect(visits[0]).toMatchObject({total:1000,discount:200,paid:800});
  // Now billed recently, so it is no longer offered.
  expect((await call('get',`patients/${other.id}/bills`)).body).toEqual([]);
 });

 it('takes bills and medicines in one payment, with percent and rupee discounts',async()=>{
  const c=(await call('post','checkout',{patientId,amount:2840,method:'Cash',
   bills:[{sourceType:'visit',id:visitId,discountType:'percent',discount:10},{sourceType:'order',id:orderId,discountType:'amount',discount:250}],
   items:[{medicineId,quantity:2,discountType:'amount',discount:10}]})).body;
  // 1000 − 10% = 900; 2000 − 250 = 1750; 2 × 150 − 10 = 290.
  expect(c.total).toBe(2940);
  expect(c.bills.map((b:any)=>[b.discount,b.due,b.paidNow])).toEqual([[100,900,900],[250,1750,1750]]);
  expect(c.sale.items[0]).toMatchObject({discount:10,discountType:'amount',lineTotal:290});
  expect(c.salePaid).toBe(190);
  expect(c.payments).toHaveLength(3);
  const s=await summary();
  expect(s.income).toMatchObject({doctor:900,lab:1750,pharmacy:290,total:2940});
  expect(s.outstanding.items.map((x:any)=>[x.sourceType,x.due])).toEqual([['sale',100]]);
  expect((await call('get',`patients/${patientId}/bills`)).body).toEqual([]);
  const order=(await call('get','orders')).body[0];
  expect(order).toMatchObject({total:2000,discount:250,discountType:'amount',discountBy:'admin@desk.test'});
  // A paid bill cannot be taken again.
  expect((await call('post','checkout',{patientId,bills:[{sourceType:'visit',id:visitId}]})).status).toBe(409);
 });

 it('checks every discount before saving anything',async()=>{
  const stock=async()=>(await call('get','medicines')).body[0].stock;
  expect((await call('post','checkout',{patientId,bills:[{sourceType:'visit',id:visitId,discountType:'amount',discount:1000.01}],items:[{medicineId,quantity:1}]})).status).toBe(400);
  expect((await call('post','checkout',{patientId,bills:[{sourceType:'visit',id:visitId,discountType:'percent',discount:101}]})).status).toBe(400);
  expect((await call('post','checkout',{items:[{medicineId,quantity:1,discountType:'amount',discount:150.01}]})).status).toBe(400);
  expect((await call('post','pharmacy/sales',{items:[{medicineId,quantity:1,discountType:'other',discount:1}]})).status).toBe(400);
  expect(await stock()).toBe(10);
  expect((await call('get','pharmacy/sales')).body).toHaveLength(0);
  expect((await call('get',`patients/${patientId}/bills`)).body.map((b:any)=>b.discount)).toEqual([0,0]);
  // More received than the total is refused.
  expect((await call('post','checkout',{patientId,bills:[{sourceType:'visit',id:visitId}],amount:1000.5,method:'Cash'})).status).toBe(400);
 });

 it('pays bills before medicines when only part is received, and a later discount replaces the earlier one',async()=>{
  const c=(await call('post','checkout',{patientId,amount:1500,method:'Card',bills:[{sourceType:'visit',id:visitId},{sourceType:'order',id:orderId}]})).body;
  expect(c.bills.map((b:any)=>b.paidNow)).toEqual([1000,500]);
  const left=(await call('get',`patients/${patientId}/bills`)).body;
  expect(left).toMatchObject([{sourceType:'order',paid:500,due:1500}]);
  // A discount larger than what is still due is refused; a smaller one settles the rest.
  expect((await call('post','checkout',{patientId,bills:[{sourceType:'order',id:orderId,discountType:'amount',discount:1501}]})).status).toBe(400);
  const d=(await call('post','checkout',{patientId,amount:1300,method:'Cash',bills:[{sourceType:'order',id:orderId,discountType:'percent',discount:10}]})).body;
  expect(d.bills[0]).toMatchObject({discount:200,due:1300,paidNow:1300});
 });

 it('adds charges typed in at the counter, such as nursing, with their own discount',async()=>{
  const c=(await call('post','checkout',{patientId,amount:1300,method:'Cash',bills:[{sourceType:'visit',id:visitId}],
   charges:[{description:'  Nursing  care ',amount:500,discountType:'amount',discount:200}]})).body;
  expect(c.charges).toMatchObject({patientName:'Example Patient',total:300,items:[{description:'Nursing care',amount:500,discountType:'amount',discount:200,lineTotal:300}]});
  expect(c.charges.number).toMatch(/^SVC-/);
  expect([c.total,c.chargesPaid]).toEqual([1300,300]);
  expect((await summary()).income).toMatchObject({doctor:1000,services:300});
  // Charges alone, for a walk-in, left unpaid, show as due.
  const walk=(await call('post','checkout',{charges:[{description:'Injection',amount:150}]})).body;
  expect(walk.charges.patientName).toBeNull();
  expect((await summary()).outstanding.items.some((x:any)=>x.sourceType==='charge'&&x.due===150)).toBe(true);
  expect((await call('post','payments',{sourceType:'charge',sourceId:walk.charges.id,amount:150,method:'Cash'})).status).toBe(201);
  // Invalid charges save nothing.
  for(const bad of [{description:'N',amount:100},{description:'Nursing',amount:0},{description:'Nursing',amount:100,discount:101},{description:'Nursing',amount:100,discountType:'amount',discount:100.01},{description:'Nursing',amount:100,extra:1}])
   expect((await call('post','checkout',{charges:[bad]})).status).toBe(400);
  expect((await store.list('charges','desk'))).toHaveLength(2);
 });

 it('follows roles: pharmacists take bills, lab staff cannot, accountants cannot sell medicines',async()=>{
  for(const [role,email] of [['pharmacy','rx@desk.test'],['lab','lab@desk.test'],['accounts','acc@desk.test']])await call('post','users',{name:'Example '+role,email,role,password:PW});
  const rx=await loginAs('rx@desk.test'),lab=await loginAs('lab@desk.test'),acc=await loginAs('acc@desk.test');
  expect((await call('get',`patients/${patientId}/bills`,undefined,lab)).status).toBe(403);
  expect((await call('post','checkout',{patientId,bills:[{sourceType:'visit',id:visitId}]},lab)).status).toBe(403);
  expect((await call('post','checkout',{items:[{medicineId,quantity:1}]},acc)).status).toBe(403);
  expect((await call('post','checkout',{patientId,amount:1000,method:'Cash',bills:[{sourceType:'visit',id:visitId}]},rx)).status).toBe(201);
  // Another workspace cannot see or pay these bills.
  const other=createApp(store,{email:'admin@other.test',password:PW,tenant:'other'});
  const oc=(await request(other).post('/api/login').send({email:'admin@other.test',password:PW})).headers['set-cookie'];
  expect((await request(other).get(`/api/patients/${patientId}/bills`).set('Cookie',oc)).status).toBe(400);
  expect((await request(other).post('/api/checkout').set('Cookie',oc).send({patientId,bills:[{sourceType:'order',id:orderId}]})).status).toBe(400);
 });
});
