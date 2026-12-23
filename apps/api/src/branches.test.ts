import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional clinic, people, prices and medicines used only for tests.
const PASSWORD='Testing-password-123',today=new Date().toISOString().slice(0,10);
let store:MemoryStore,app:any,admin:any,B:string,tests:string,med:any,patient:any;
const signIn=async(email:string,a=app)=>(await request(a).post('/api/login').send({email,password:PASSWORD})).headers['set-cookie'];
type Who={c:any;b?:string};
const call=(method:string,path:string,who:Who,body?:object)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',who.c);if(who.b)r.set('X-Branch',who.b);return body?r.send(body):r;};
const get=async(path:string,who:Who)=>(await call('get',path,who)).body;
const A=()=>({c:admin}),inB=()=>({c:admin,b:B}),all=()=>({c:admin,b:'all'});
const staff=async(role:string,branchIds?:string[])=>{const email=`${role}-${Math.random().toString(36).slice(2,8)}@example.test`;const r=await call('post','users',A(),{name:'Sample '+role,email,role,password:PASSWORD,...(branchIds?{branchIds}:{})});expect(r.status).toBe(201);return {id:r.body.id,doctorId:r.body.doctorId,email,c:await signIn(email)};};
const summary=(who:Who)=>get(`accounting/summary?from=${today}&to=${today}`,who);

beforeEach(async()=>{
 store=new MemoryStore();app=createApp(store,{email:'owner@example.test',password:PASSWORD,tenant:'t'});admin=await signIn('owner@example.test');
 await call('put','pharmacy/settings',A(),{markup:0});
 B=(await call('post','branches',A(),{name:'City branch',address:'Sample Road 1',phone:'0300-0000000'})).body.id;
 tests=(await call('post','catalog',A(),{code:'demo-test',name:'Demo Test',department:'Demo',sample:'Demo sample',price:1000,tat:'1 hour'})).body.id;
 med=(await call('post','medicines',A(),{name:'Demo Medicine',strength:'',form:'Tablet',price:10,stock:50,reorderLevel:5,expiry:'2030-06'})).body;
 patient=(await call('post','patients',A(),{name:'Example Patient',phone:'03001234567',age:40,sex:'Male'})).body;
});

describe('branches',()=>{
 it('starts with the main branch and lets an administrator add and rename branches',async()=>{
  expect((await get('branches',A())).map((b:any)=>b.name)).toEqual(['Main branch','City branch']);
  expect((await call('post','branches',A(),{name:'city BRANCH'})).status).toBe(409);
  for(const bad of [{},{name:'x'},{name:'Fine',extra:1}])expect((await call('post','branches',A(),bad)).status).toBe(400);
  expect((await call('patch','branches/main',A(),{name:'Head office',address:'Demo Street',phone:''})).status).toBe(200);
  expect((await call('patch','branches/main',A(),{name:'Head office 2'})).status).toBe(200);
  expect((await get('branches',A()))[0]).toEqual({id:'main',name:'Head office 2',address:'',phone:''});
  expect((await call('patch','branches/nope',A(),{name:'Nothing'})).status).toBe(404);
  const lab=await staff('lab');
  expect((await call('post','branches',lab,{name:'Mine'})).status).toBe(403);
  expect((await call('patch','branches/main',lab,{name:'Mine'})).status).toBe(403);
 });

 it('adds branches only on a plan that has them, and keeps the clinics apart',async()=>{
  const signup=async(planId:string,email:string)=>{const r=await request(app).post('/api/signup').send({organizationName:'Sample '+planId,ownerName:'Sample Owner',email,password:PASSWORD,phone:'03000000000',plan:{planId}});expect(r.status).toBe(201);return {c:r.headers['set-cookie']};};
  const pro=await signup('pro','pro@example.test'),premium=await signup('premium','premium@example.test');
  expect((await call('post','branches',pro,{name:'Second'})).status).toBe(403);
  expect(await get('me',pro)).toMatchObject({canAddBranches:false,branch:'main'});
  const id=(await call('post','branches',premium,{name:'Second'})).body.id;
  expect(id).toBeTruthy();
  // Another clinic's branch id means nothing here, even for an administrator.
  expect((await call('get','orders',{...pro,b:id})).status).toBe(403);
  expect((await call('get','orders',{c:admin,b:id})).status).toBe(403);
  expect((await call('post','users',{c:pro.c},{name:'Sample',email:'s@example.test',role:'lab',password:PASSWORD,branchIds:[id]})).status).toBe(400);
  // Leaving the plan keeps the branch and its records but stops new ones.
  const org=(await store.list('organizations','_platform')).find(o=>o.email==='premium@example.test')!;
  await store.update('organizations','_platform',org.id,{planId:'pro',planName:'Pro',branches:false});
  expect((await call('post','branches',premium,{name:'Third'})).status).toBe(403);
  expect((await call('get','orders',{...premium,b:id})).status).toBe(200);
  expect((await call('patch','branches/'+id,premium,{name:'Second renamed'})).status).toBe(200);
 });

 it('gives staff only their own branches',async()=>{
  const lab=await staff('lab',[B]);
  const me=await get('me',{c:lab.c,b:'main'});
  expect(me.branch).toBe(B);expect(me.branches.filter((b:any)=>b.mine).map((b:any)=>b.id)).toEqual([B]);
  for(const b of ['main','all','unknown','__proto__'])expect((await call('get','orders',{c:lab.c,b})).status).toBe(403);
  // Without naming a branch the staff member is in their own one.
  await call('post','orders',A(),{patientId:patient.id,testIds:[tests]});
  expect(await get('orders',lab)).toEqual([]);
  // Someone without a choice is in the main branch.
  const old=await staff('lab');
  expect((await get('orders',old)).length).toBe(1);expect((await call('get','orders',{c:old.c,b:B})).status).toBe(403);
  // A change of branches ends the session and applies at once.
  expect((await call('patch','users/'+old.id,A(),{branchIds:['main',B]})).status).toBe(200);
  expect((await call('get','orders',old)).status).toBe(401);
  const again={c:await signIn(old.email),b:B};expect(await get('orders',again)).toEqual([]);
  for(const bad of [[],['nope'],[B,B],'main'])expect((await call('patch','users/'+old.id,A(),{branchIds:bad})).status).toBe(400);
 });
});

describe('records of a branch',()=>{
 it('keeps orders, samples, bills, payments, expenses and accounts apart',async()=>{
  const order=(await call('post','orders',inB(),{patientId:patient.id,testIds:[tests]})).body;
  const mainOrder=(await call('post','orders',A(),{patientId:patient.id,testIds:[tests]})).body;
  expect(order.branchId).toBe(B);expect('branchId' in mainOrder).toBe(false);
  const labA=await staff('lab',['main']),accA=await staff('accounts',['main']),accB=await staff('accounts',[B]),receptionA=await staff('reception',['main']);
  expect((await get('orders',labA)).map((o:any)=>o.id)).toEqual([mainOrder.id]);
  expect((await call('get',`orders/${order.id}/samples`,labA)).status).toBe(404);
  expect((await call('patch','orders/'+order.id,labA,{status:'Collected'})).status).toBe(404);
  expect((await call('put',`orders/${order.id}/results`,labA,{results:[]})).status).toBe(404);
  for(const path of [`samples/${order.sampleIds[0]}`])expect((await call('get',path,labA)).status).toBe(404);
  expect((await call('post',`samples/${order.sampleIds[0]}/collect`,labA,{})).status).toBe(404);
  expect((await get(`patients/${patient.id}/bills`,receptionA)).map((b:any)=>b.id)).toEqual([mainOrder.id]);
  expect((await call('post','payments',accA,{sourceType:'order',sourceId:order.id,amount:10,method:'Cash'})).status).toBe(404);
  expect((await call('post','checkout',receptionA,{patientId:patient.id,bills:[{sourceType:'order',id:order.id}],amount:10,method:'Cash'})).status).toBe(409);
  const paid=(await call('post','payments',accB,{sourceType:'order',sourceId:order.id,amount:400,method:'Cash'})).body;
  const spent=(await call('post','expenses',accB,{date:today,category:'Rent',description:'Demo rent',amount:70,method:'Cash'})).body;
  expect(await get('payments',accA)).toEqual([]);expect(await get('expenses',accA)).toEqual([]);
  expect((await call('post',`payments/${paid.id}/void`,accA,{reason:'Not mine'})).status).toBe(404);
  expect((await call('post',`expenses/${spent.id}/void`,accA,{reason:'Not mine'})).status).toBe(404);
  const [a,b,c]=[await summary(accA),await summary(accB),await summary(all())];
  expect([a.income.total,a.received.total,a.expenses.total,a.outstanding.total]).toEqual([1000,0,0,1000]);
  expect([b.income.total,b.received.total,b.expenses.total,b.outstanding.total]).toEqual([1000,400,70,600]);
  expect([c.income.total,c.received.total,c.expenses.total,c.outstanding.total]).toEqual([2000,400,70,1600]);
  expect(c.byBranch).toEqual([{id:'main',name:'Main branch',income:1000,received:0,expenses:0},{id:B,name:'City branch',income:1000,received:400,expenses:70}]);
  expect(a.byBranch).toBeUndefined();
  const dash=async(w:Who)=>(await get('dashboard',w)).money.reduce((n:number,x:any)=>n+x.billed,0);
  expect([await dash(accA),await dash(accB),await dash(all())]).toEqual([1000,1000,2000]);
 });

 it('refuses new branch records under "All branches", but a payment follows its bill',async()=>{
  const order=(await call('post','orders',inB(),{patientId:patient.id,testIds:[tests]})).body;
  for(const [path,body] of [['patients',{name:'Someone Else',phone:'03007654321',age:20,sex:'Male'}],['orders',{patientId:patient.id,testIds:[tests]}],['checkout',{items:[{medicineId:med.id,quantity:1}]}],['pharmacy/sales',{items:[{medicineId:med.id,quantity:1}]}],['expenses',{date:today,category:'Rent',description:'Demo',amount:5,method:'Cash'}],[`patients/${patient.id}/visits`,{}],[`medicines/${med.id}/transfer`,{toBranchId:B,quantity:1}]] as [string,object][])
   {const r=await call('post',path,all(),body);expect([path,r.status]).toEqual([path,400]);expect(r.body.error).toMatch(/Choose a branch/);}
  expect((await call('put',`medicines/${med.id}/stock`,all(),{quantity:3,reason:'Counted'})).status).toBe(400);
  expect((await get('patients',A())).length).toBe(1);
  const p=await call('post','payments',all(),{sourceType:'order',sourceId:order.id,amount:100,method:'Cash'});
  expect(p.status).toBe(201);expect((await get('payments',inB())).length).toBe(1);expect(await get('payments',A())).toEqual([]);
 });

 it('issues a replacement sample in the branch of the order',async()=>{
  const order=(await call('post','orders',inB(),{patientId:patient.id,testIds:[tests]})).body;
  await call('post',`samples/${order.sampleIds[0]}/collect`,all(),{});
  const r=await call('post',`samples/${order.sampleIds[0]}/reject`,all(),{category:'Other',reason:'Demo reason'});
  expect(r.status).toBe(200);
  expect((await get(`orders/${order.id}/samples`,inB())).length).toBe(2);
 });

 it('shares the medical history but not another branch’s prices',async()=>{
  const order=(await call('post','orders',inB(),{patientId:patient.id,testIds:[tests]})).body;
  await call('put',`medicines/${med.id}/stock`,inB(),{quantity:9,reason:'Counted'});
  await call('post','pharmacy/sales',inB(),{patientId:patient.id,items:[{medicineId:med.id,quantity:2}]});
  const pharmacyA=await staff('pharmacy',['main']),labA=await staff('lab',['main']),pharmacyB=await staff('pharmacy',[B]);
  const seen=await get(`patients/${patient.id}/record`,pharmacyA);
  expect(seen.sales[0].items[0]).toMatchObject({name:'Demo Medicine',quantity:2});
  expect(JSON.stringify(seen.sales)).not.toMatch(/total|price|lineTotal/i);
  expect((await get(`patients/${patient.id}/record`,pharmacyB)).sales[0].total).toBe(20);
  const lab=await get(`patients/${patient.id}/record`,labA);
  expect(lab.orders[0]).toMatchObject({id:order.id,branchId:B});expect(JSON.stringify(lab.orders)).not.toMatch(/total|price/i);
  // A patient with records in another branch cannot be deleted from here.
  expect((await call('delete','patients/'+patient.id,A())).status).toBe(409);
 });

 it('lets a doctor follow their patient’s tests in every branch, without the prices of other branches',async()=>{
  const doctor=await staff('doctor',['main']);
  await call('patch','patients/'+patient.id,A(),{doctorId:doctor.doctorId});
  const other=(await call('post','patients',A(),{name:'Other Patient',phone:'03001234568',age:40,sex:'Male'})).body;
  const order=(await call('post','orders',inB(),{patientId:patient.id,testIds:[tests]})).body,foreign=(await call('post','orders',inB(),{patientId:other.id,testIds:[tests]})).body;
  const list=await get('orders',doctor);
  expect(list.map((o:any)=>o.id)).toEqual([order.id]);expect(JSON.stringify(list)).not.toMatch(/total|price/i);
  expect((await call('get',`orders/${order.id}/samples`,doctor)).body.length).toBe(1);
  expect((await call('get',`orders/${foreign.id}/samples`,doctor)).status).toBe(404);
 });

 it('sends a suggestion to the branch it was made in, and any branch can fulfil it',async()=>{
  const labA=await staff('lab',['main']),labB=await staff('lab',[B]);
  const [s]=(await call('post',`patients/${patient.id}/suggestions`,inB(),{testIds:[tests],medicines:[]})).body;
  expect((await get('suggestions',labB)).length).toBe(1);expect(await get('suggestions',labA)).toEqual([]);
  expect((await get('notifications',labB)).unread).toBe(1);expect((await get('notifications',labA)).unread).toBe(0);
  expect((await call('post','orders',labA,{patientId:patient.id,testIds:[tests],suggestionId:s.id})).status).toBe(201);
  expect((await get('suggestions',labB))[0].status).toBe('Done');
 });

 it('bills the doctor fee in the branch of the visit',async()=>{
  const d=(await call('post','doctors',A(),{name:'Dr. Sample',specialty:'',phone:'',fee:500})).body;
  const p=(await call('post','patients',inB(),{name:'Fee Patient',phone:'03001110000',age:30,sex:'Female',doctorId:d.id})).body;
  expect(p.visit.branchId).toBe(B);
  expect(await get(`patients/${p.id}/visits`,A())).toEqual([]);expect((await get(`patients/${p.id}/visits`,inB())).length).toBe(1);
  // The same fee is not offered again elsewhere on the same day.
  expect(await get(`patients/${p.id}/bills`,A())).toEqual([]);
  expect((await call('post',`visits/${p.visit.id}/void`,A(),{reason:'Wrong branch'})).status).toBe(404);
 });

 it('prints the address of the branch',async()=>{
  await call('put','report-settings',A(),{heading:'Demo LABORATORY',address:'Main Street',phone:'111',email:'',collectedAt:'',signatures:[]});
  expect(await get('report-settings',inB())).toMatchObject({address:'Main Street',phone:'111'});
  expect(await get('report-settings?branch='+B,A())).toMatchObject({heading:'Demo LABORATORY',address:'Sample Road 1',phone:'0300-0000000',collectedAt:'City branch'});
  expect(await get('report-settings?branch=main',A())).toMatchObject({address:'Main Street',phone:'111',collectedAt:''});
  expect((await call('get','report-settings?branch=nope',A())).status).toBe(404);
 });

 it('does not answer a repeated save from another branch',async()=>{
  const key='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',body={date:today,category:'Rent',description:'Demo',amount:5,method:'Cash'};
  expect((await call('post','expenses',A(),body).set('X-Idempotency-Key',key)).status).toBe(201);
  expect((await call('post','expenses',inB(),body).set('X-Idempotency-Key',key)).status).toBe(409);
 });
});

describe('stock of a branch',()=>{
 const stockIn=async(who:Who)=>{const m=(await get('medicines',who)).find((x:any)=>x.id===med.id);return [m.stock,m.expiry,m.reorderLevel];};
 it('shares names and prices, and keeps quantity, expiry and reorder level apart',async()=>{
  expect(await stockIn(inB())).toEqual([0,'',5]);
  const pharmacist=await staff('pharmacy',[B]);
  expect((await call('put',`medicines/${med.id}/stock`,pharmacist,{quantity:8,reason:'Counted',expectedRev:0})).body).toMatchObject({stock:8,rev:1});
  expect((await call('put',`medicines/${med.id}/stock`,pharmacist,{quantity:9,reason:'Counted',expectedRev:0})).status).toBe(409);
  const edited=await call('patch','medicines/'+med.id,pharmacist,{price:12,expiry:'2029-01',reorderLevel:7});
  expect(edited.body).toMatchObject({price:12,stock:8,expiry:'2029-01',reorderLevel:7});
  expect(await stockIn(A())).toEqual([50,'2030-06',5]);expect((await get('medicines',A()))[0].price).toBe(12);
  expect(await stockIn(all())).toEqual([58,'2029-01',5]);
  expect((await get('medicines',all()))[0].stocks).toEqual([{branchId:'main',stock:50},{branchId:B,stock:8}]);
  // A sale takes stock from its own branch only.
  expect((await call('post','pharmacy/sales',pharmacist,{items:[{medicineId:med.id,quantity:9}]})).status).toBe(409);
  expect((await call('post','pharmacy/sales',pharmacist,{items:[{medicineId:med.id,quantity:2}]})).status).toBe(201);
  expect([(await stockIn(A()))[0],(await stockIn(inB()))[0]]).toEqual([50,6]);
  expect((await get(`medicines/${med.id}/movements`,A())).length).toBe(1);
  expect((await get(`medicines/${med.id}/movements`,pharmacist)).map((x:any)=>x.change)).toEqual([8,-2]);
  // The low-stock notice goes to this branch only: 8 → 6 crosses its own level of 7.
  expect((await get('notifications',pharmacist)).items[0]).toMatchObject({type:'stock.low',branchId:B,params:{stock:6}});
 });

 it('adds and imports medicines with the quantity in the branch that did it',async()=>{
  const made=(await call('post','medicines',inB(),{name:'Second Medicine',strength:'',form:'Syrup',price:30,stock:4,expiry:'2031-01'})).body;
  expect(made).toMatchObject({stock:4,expiry:'2031-01'});
  expect((await get('medicines',A())).find((m:any)=>m.id===made.id)).toMatchObject({stock:0,expiry:''});
  const r=await call('post','medicines/import',inB(),{existing:'add',rows:[{name:'Demo Medicine',strength:'',form:'Tablet',price:11,stock:5}]});
  expect(r.body.updated[0]).toMatchObject({stock:5,price:11});
  expect(await stockIn(A())).toEqual([50,'2030-06',5]);
 });

 it('moves stock to another branch with a record on both sides',async()=>{
  const pharmacist=await staff('pharmacy',['main']),path=`medicines/${med.id}/transfer`;
  for(const bad of [{toBranchId:'main',quantity:1},{toBranchId:'nope',quantity:1},{toBranchId:B,quantity:0},{toBranchId:B,quantity:1.5},{toBranchId:B,quantity:-3},{toBranchId:B,quantity:1,extra:1}])expect((await call('post',path,pharmacist,bad)).status).toBe(400);
  expect((await call('post',path,pharmacist,{toBranchId:B,quantity:51})).status).toBe(409);
  const r=await call('post',path,pharmacist,{toBranchId:B,quantity:20,note:'Demo note'});
  expect(r.status).toBe(201);expect(r.body.stock).toBe(30);
  expect([await stockIn(A()),await stockIn(inB())]).toEqual([[30,'2030-06',5],[20,'2030-06',5]]);
  const out=(await get(`medicines/${med.id}/movements`,A())).at(-1),into=(await get(`medicines/${med.id}/movements`,inB())).at(-1);
  expect(out).toMatchObject({type:'Transfer out',change:-20,to:30,reason:'To City branch · Demo note'});
  expect(into).toMatchObject({type:'Transfer in',change:20,to:20,reason:'From Main branch · Demo note',transferId:out.transferId});
  // Stock cannot be pulled out of a branch the pharmacist does not work in.
  expect((await call('post',path,{...pharmacist,b:B},{toBranchId:'main',quantity:1})).status).toBe(403);
  for(const role of ['reception','lab','accounts','doctor'])expect((await call('post',path,await staff(role,['main']),{toBranchId:B,quantity:1})).status).toBe(403);
  // The stock value counts each branch once and all of them together.
  expect([(await summary(A())).stock.units,(await summary(inB())).stock.units,(await summary(all())).stock.units]).toEqual([30,20,50]);
 });

 it('never loses or invents stock when many transfers and sales happen at once, or when one fails',async()=>{
  const jobs=[...Array.from({length:6},()=>call('post',`medicines/${med.id}/transfer`,A(),{toBranchId:B,quantity:5})),...Array.from({length:4},()=>call('post','pharmacy/sales',A(),{items:[{medicineId:med.id,quantity:1}]}))];
  const done=await Promise.all(jobs),sent=done.slice(0,6).filter(r=>r.status===201).length*5,sold=done.slice(6).filter(r=>r.status===201).length;
  expect(sent+sold).toBeGreaterThan(0);
  expect([(await stockIn(A()))[0],(await stockIn(inB()))[0]]).toEqual([50-sent-sold,sent]);
  const add=store.add.bind(store),update=store.update.bind(store),before=(await stockIn(A()))[0];
  store.add=async(k:string,...r:any[])=>{if(k==='branchStock')throw new Error('down');return (add as any)(k,...r);};
  store.update=async(k:string,...r:any[])=>{if(k==='branchStock')throw new Error('down');return (update as any)(k,...r);};
  expect((await call('post',`medicines/${med.id}/transfer`,A(),{toBranchId:B,quantity:2})).status).toBe(500);
  store.add=add;store.update=update;
  expect([(await stockIn(A()))[0],(await stockIn(inB()))[0]]).toEqual([before,sent]);
 });
});
