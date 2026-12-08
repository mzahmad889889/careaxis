import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional amounts, medicines and identities used only for tests.
let store:MemoryStore,app:any,cookie:any;
async function signIn(tenant:string){
 const a=createApp(store,{email:`admin@${tenant}.test`,password:'Testing-password-123',tenant});
 const c=(await request(a).post('/api/login').send({email:`admin@${tenant}.test`,password:'Testing-password-123'})).headers['set-cookie'];
 return {a,c};
}
const call=(method:'get'|'post'|'put',path:string,body?:object,a=app,c=cookie)=>{const r=(request(a) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const today=new Date().toISOString().slice(0,10);

async function labOrder(){
 await call('post','catalog',{code:'demo-test',name:'Demo Test',department:'Demo',sample:'Demo sample',price:1000,tat:'1 hour'});
 const pid=(await call('post','patients',{name:'Example Patient',phone:'03001234567',age:40,sex:'Male'})).body.id;
 return (await call('post','orders',{patientId:pid,testIds:['demo-test']})).body;
}
async function pharmacySale(){
 const m=(await call('post','medicines',{name:'Demo Medicine',strength:'',form:'Tablet',price:25.5,stock:50})).body;
 return (await call('post','pharmacy/sales',{items:[{medicineId:m.id,quantity:2}]})).body;
}

// Sales here are priced at the retail price (markup 0%); markup has its own tests.
beforeEach(async()=>{store=new MemoryStore();({a:app,c:cookie}=await signIn('lab-a'));await call('put','pharmacy/settings',{markup:0});});

describe('payments',()=>{
 it('records payments against lab orders and pharmacy sales, never above the amount due',async()=>{
  const order=await labOrder(),sale=await pharmacySale();
  const p1=await call('post','payments',{sourceType:'order',sourceId:order.id,amount:600,method:'Cash'});
  expect(p1.status).toBe(201);
  expect(p1.body).toMatchObject({sourceType:'order',sourceId:order.id,sourceNumber:order.number,amount:600,method:'Cash',status:'Recorded'});
  expect((await call('post','payments',{sourceType:'order',sourceId:order.id,amount:400.01,method:'Cash'})).status).toBe(400);
  expect((await call('post','payments',{sourceType:'order',sourceId:order.id,amount:400,method:'Card'})).status).toBe(201);
  expect((await call('post','payments',{sourceType:'order',sourceId:order.id,amount:1,method:'Cash'})).status).toBe(400);
  expect((await call('post','payments',{sourceType:'sale',sourceId:sale.id,amount:51,method:'Mobile wallet',note:'Paid at counter'})).status).toBe(201);
  for(const bad of [{sourceType:'order',sourceId:'missing',amount:1,method:'Cash'},{sourceType:'other',sourceId:order.id,amount:1,method:'Cash'},{sourceType:'sale',sourceId:sale.id,amount:0,method:'Cash'},{sourceType:'sale',sourceId:sale.id,amount:1.001,method:'Cash'},{sourceType:'sale',sourceId:sale.id,amount:1,method:'Cheque?'}])
   expect([400,404]).toContain((await call('post','payments',bad)).status);
 });

 it('voids a payment with a reason, which makes the amount due again',async()=>{
  const order=await labOrder();
  const p=(await call('post','payments',{sourceType:'order',sourceId:order.id,amount:1000,method:'Cash'})).body;
  expect((await call('post',`payments/${p.id}/void`,{})).status).toBe(400);
  const voided=await call('post',`payments/${p.id}/void`,{reason:'Entered twice'});
  expect(voided.body).toMatchObject({status:'Voided',voidReason:'Entered twice',voidedBy:'admin@lab-a.test'});
  expect((await call('post',`payments/${p.id}/void`,{reason:'Again'})).status).toBe(409);
  expect((await call('post','payments',{sourceType:'order',sourceId:order.id,amount:1000,method:'Cash'})).status).toBe(201);
 });
});

describe('expenses',()=>{
 it('records and voids expenses with validation',async()=>{
  const e=await call('post','expenses',{date:today,category:'Supplies',description:'Demo supplies',amount:250.75,method:'Cash'});
  expect(e.status).toBe(201);
  expect(e.body).toMatchObject({category:'Supplies',amount:250.75,status:'Recorded'});
  for(const bad of [{date:'2026-13-01'},{category:'Gifts'},{description:''},{amount:-5},{method:''}])
   expect((await call('post','expenses',{date:today,category:'Supplies',description:'Demo',amount:10,method:'Cash',...bad})).status).toBe(400);
  expect((await call('post',`expenses/${e.body.id}/void`,{reason:'Wrong amount'})).body.status).toBe('Voided');
 });
});

describe('summary',()=>{
 it('shows income from stock sold in the range and the value of stock in hand',async()=>{
  await call('put','pharmacy/settings',{markup:10});
  await pharmacySale(); // 2 of 50 at retail 25.5 + 10% = 28.05 each
  await call('post','medicines',{name:'Own Price',form:'Syrup',price:100,sellPrice:150,discount:50,stock:3});
  await call('post','medicines',{name:'Expired',form:'Syrup',price:100,stock:9,expiry:'2020-01'});
  await call('post','medicines',{name:'This Month',form:'Syrup',price:10,sellPrice:10,stock:1,expiry:today.slice(0,7)});
  const gone=(await call('post','medicines',{name:'Inactive',form:'Syrup',price:100,stock:9})).body;
  await (request(app) as any).patch('/api/medicines/'+gone.id).set('Cookie',cookie).send({active:false});
  await call('post','medicines',{name:'Empty',form:'Syrup',price:100,stock:0});
  const get=async(day:string,a=app,c=cookie)=>(await call('get',`accounting/summary?from=${day}&to=${day}&tzOffset=0`,undefined,a,c)).body.stock;
  expect(await get(today)).toEqual({sold:56.1,soldUnits:2,sellValue:48*28.05+450+10,retailValue:48*25.5+300+10,profit:272.4,units:52,medicines:3,expired:1});
  expect(await get('2020-01-01')).toMatchObject({sold:0,soldUnits:0,units:52});
  const other=await signIn('lab-b');
  expect(await get(today,other.a,other.c)).toMatchObject({sold:0,sellValue:0,units:0});
 });

 it('shows retail, sell price after discount and profit of the medicines sold in the range',async()=>{
  await call('put','pharmacy/settings',{markup:0});
  const add=async(name:string,price:number,sellPrice:number)=>(await call('post','medicines',{name,form:'Tablet',price,sellPrice,stock:20})).body.id;
  const a=await add('Example A',100,150),b=await add('Example B',80,90);
  const get=async(day=today)=>(await call('get',`accounting/summary?from=${day}&to=${day}&tzOffset=0`)).body.medicineSales;
  expect(await get()).toEqual({retail:0,sell:0,profit:0});
  await call('post','pharmacy/sales',{items:[{medicineId:a,quantity:1}]});
  expect(await get()).toEqual({retail:100,sell:150,profit:50});
  // Discounts lower the sell price and the profit, which can become a loss.
  await call('post','pharmacy/sales',{items:[{medicineId:a,quantity:2,discountType:'amount',discount:30},{medicineId:b,quantity:1,discount:50}]});
  expect(await get()).toEqual({retail:380,sell:465,profit:85});
  await call('post','pharmacy/sales',{items:[{medicineId:b,quantity:2,discount:100}]});
  expect(await get()).toEqual({retail:540,sell:465,profit:-75});
  // A later price change never alters sales already made; older sales without a retail price count at their unit price.
  await (request(app) as any).patch('/api/medicines/'+a).set('Cookie',cookie).send({price:500});
  expect((await get()).retail).toBe(540);
  await store.add('pharmacySales','lab-a',{id:'old',number:'RX-OLD',items:[{medicineId:a,quantity:2,unitPrice:10,lineTotal:20}],total:20,createdAt:'2020-01-01T10:00:00Z'});
  expect(await get('2020-01-01')).toEqual({retail:20,sell:20,profit:0});
 });

 it('totals income, money received, expenses and amounts due for a date range',async()=>{
  const order=await labOrder(),sale=await pharmacySale();
  await call('post','payments',{sourceType:'order',sourceId:order.id,amount:600,method:'Cash'});
  await call('post','payments',{sourceType:'sale',sourceId:sale.id,amount:51,method:'Card'});
  const voided=(await call('post','payments',{sourceType:'order',sourceId:order.id,amount:100,method:'Cash'})).body;
  await call('post',`payments/${voided.id}/void`,{reason:'Test'});
  await call('post','expenses',{date:today,category:'Rent',description:'Demo rent',amount:300,method:'Bank transfer'});
  const e2=(await call('post','expenses',{date:today,category:'Supplies',description:'Voided',amount:999,method:'Cash'})).body;
  await call('post',`expenses/${e2.id}/void`,{reason:'Test'});

  const s=(await call('get',`accounting/summary?from=${today}&to=${today}&tzOffset=0`)).body;
  expect(s.income).toEqual({lab:1000,pharmacy:51,doctor:0,services:0,dental:0,total:1051});
  expect(s.received).toEqual({total:651,byMethod:{Cash:600,Card:51}});
  expect(s.expenses).toEqual({total:300,byCategory:{Rent:300}});
  expect(s.net).toBe(351);
  expect(s.outstanding.total).toBe(400);
  expect(s.outstanding.items).toEqual([expect.objectContaining({sourceType:'order',number:order.number,due:400})]);
  expect(s.daily).toEqual([{date:today,income:1051,received:651,expenses:300}]);

  const empty=(await call('get','accounting/summary?from=2000-01-01&to=2000-01-31&tzOffset=0')).body;
  expect(empty.income.total).toBe(0);
  expect(empty.outstanding.total).toBe(400);
  for(const q of ['from=2026-01-10&to=2026-01-01','from=bad&to=2026-01-01','from=2024-01-01&to=2026-01-01','from=2026-01-01&to=2026-01-02&tzOffset=9999'])
   expect((await call('get','accounting/summary?'+q)).status).toBe(400);
 });

 it('uses the given time zone to decide which day a record belongs to',async()=>{
  const order=await labOrder();
  const created=new Date(order.createdAt);
  const shifted=new Date(created.getTime()+14*3600_000).toISOString().slice(0,10); // UTC+14
  const s=(await call('get',`accounting/summary?from=${shifted}&to=${shifted}&tzOffset=-840`)).body;
  expect(s.income.lab).toBe(1000);
 });

 it('requires sign-in and keeps organizations separate',async()=>{
  expect((await request(app).get('/api/accounting/summary')).status).toBe(401);
  const order=await labOrder();
  const other=await signIn('lab-b');
  expect((await call('post','payments',{sourceType:'order',sourceId:order.id,amount:1,method:'Cash'},other.a,other.c)).status).toBe(404);
  expect((await call('get',`accounting/summary?from=${today}&to=${today}&tzOffset=0`,undefined,other.a,other.c)).body.income.total).toBe(0);
 });
});
