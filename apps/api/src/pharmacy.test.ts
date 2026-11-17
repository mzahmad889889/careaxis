import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore,type Data,type Store} from './store.js';

// Fictional medicine names, prices and identities used only for tests; not a formulary.
let store:Store,app:any,cookie:any;
async function signIn(tenant:string,s:Store=store){
 const a=createApp(s,{email:`admin@${tenant}.test`,password:'Testing-password-123',tenant});
 const c=(await request(a).post('/api/login').send({email:`admin@${tenant}.test`,password:'Testing-password-123'})).headers['set-cookie'];
 return {a,c};
}
const call=(method:'get'|'post'|'patch'|'put',path:string,body?:object,a=app,c=cookie)=>{const r=(request(a) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const med=(extra:object={})=>({name:'Demo Medicine A',strength:'10 mg',form:'Tablet',price:12.5,stock:100,reorderLevel:10,...extra});
const addMed=async(extra:object={})=>{const r=await call('post','medicines',med(extra));expect(r.status).toBe(201);return r.body;};
const stockOf=async(id:string)=>(await call('get','medicines')).body.find((m:any)=>m.id===id).stock;

// Sales here are priced at the retail price (markup 0%); markup has its own tests.
beforeEach(async()=>{store=new MemoryStore();({a:app,c:cookie}=await signIn('lab-a'));await call('put','pharmacy/settings',{markup:0});});

describe('medicines',()=>{
 it('requires sign-in and starts with an empty list',async()=>{
  expect((await request(app).get('/api/medicines')).status).toBe(401);
  expect((await call('get','medicines')).body).toEqual([]);
 });

 it('adds medicines with server-side validation and rejects duplicates',async()=>{
  const m=await addMed({name:'  Demo Medicine A ',expiry:'2027-06'});
  expect(m).toMatchObject({name:'Demo Medicine A',strength:'10 mg',form:'Tablet',price:12.5,stock:100,reorderLevel:10,expiry:'2027-06',active:true,rev:0});
  expect((await call('post','medicines',med({name:'demo medicine a',strength:'10 MG'}))).status).toBe(409);
  expect((await call('post','medicines',med({strength:'20 mg'}))).status).toBe(201);
  for(const bad of [{price:0},{price:-1},{price:1.234},{price:'5'},{stock:-1},{stock:1.5},{reorderLevel:-2},{name:'A'},{form:''},{expiry:'2027-13'},{expiry:'06/2027'},{extra:true}])
   expect((await call('post','medicines',med({name:'Demo Medicine Z',...bad}))).status).toBe(400);
 });

 it('edits details separately from stock and keeps an audited quantity history',async()=>{
  const m=await addMed();
  expect((await call('patch','medicines/'+m.id,{price:13,stock:500})).status).toBe(400);
  expect((await call('patch','medicines/'+m.id,{price:13,active:false})).body).toMatchObject({price:13,active:false,stock:100});
  const set=await call('put',`medicines/${m.id}/stock`,{quantity:80,reason:'Physical count'});
  expect(set.status).toBe(200);
  expect(set.body).toMatchObject({stock:80,rev:1});
  for(const bad of [{quantity:-1,reason:'x x'},{quantity:2.5,reason:'Count'},{quantity:5},{quantity:5,reason:' '}])
   expect((await call('put',`medicines/${m.id}/stock`,bad)).status).toBe(400);
  const moves=(await call('get',`medicines/${m.id}/movements`)).body;
  expect(moves.map((x:any)=>[x.type,x.from,x.to,x.change,x.reason])).toEqual([['Opening stock',0,100,100,'Added to catalog'],['Adjustment',100,80,-20,'Physical count']]);
 });

 it('allows only one of two simultaneous quantity edits made from the same view',async()=>{
  const m=await addMed();
  const r=await Promise.all([70,60].map(quantity=>call('put',`medicines/${m.id}/stock`,{quantity,reason:'Count',expectedRev:0})));
  expect(r.map(x=>x.status).sort()).toEqual([200,409]);
 });

 it('imports a batch, reporting invalid rows and skipping duplicates',async()=>{
  await addMed();
  const res=await call('post','medicines/import',{rows:[
   med({name:'Demo Medicine B'}),
   med({name:'Demo Medicine A'}),
   med({name:'Demo Medicine C',price:-3}),
   med({name:'Demo Medicine B'}),
   med({name:'Demo Medicine D',strength:'',reorderLevel:undefined}),
  ]});
  expect(res.status).toBe(200);
  expect(res.body.created.map((m:any)=>m.name)).toEqual(['Demo Medicine B','Demo Medicine D']);
  expect(res.body.created[1]).toMatchObject({strength:'',reorderLevel:0});
  expect(res.body.skipped.map((s:any)=>s.row)).toEqual([2,4]);
  expect(res.body.errors.map((e:any)=>e.row)).toEqual([3]);
  expect((await call('post','medicines/import',{rows:Array.from({length:101},(_,i)=>med({name:'Demo '+i}))})).status).toBe(400);
 });
});

describe('pharmacy sales',()=>{
 it('sells several medicines, reduces stock and keeps the prices at the time of sale',async()=>{
  const a=await addMed(),b=await addMed({name:'Demo Medicine B',price:3.35,stock:20});
  const pid=(await call('post','patients',{name:'Example Patient',phone:'03001234567',age:40,sex:'Male'})).body.id;
  const sale=await call('post','pharmacy/sales',{patientId:pid,items:[{medicineId:a.id,quantity:3},{medicineId:b.id,quantity:3}]});
  expect(sale.status).toBe(201);
  expect(sale.body).toMatchObject({patientId:pid,patientName:'Example Patient',total:47.55});
  expect(sale.body.items[1]).toMatchObject({name:'Demo Medicine B',unitPrice:3.35,quantity:3,lineTotal:10.05});
  expect(await stockOf(a.id)).toBe(97);expect(await stockOf(b.id)).toBe(17);
  await call('patch','medicines/'+a.id,{price:99});
  expect((await call('get','pharmacy/sales')).body[0].total).toBe(47.55);
  expect((await call('get',`medicines/${a.id}/movements`)).body.at(-1)).toMatchObject({type:'Sale',change:-3,saleId:sale.body.id});
 });

 it('rejects a sale with insufficient stock and restores lines already taken',async()=>{
  const a=await addMed({stock:10}),b=await addMed({name:'Demo Medicine B',stock:2});
  const res=await call('post','pharmacy/sales',{items:[{medicineId:a.id,quantity:5},{medicineId:b.id,quantity:3}]});
  expect(res.status).toBe(409);
  expect(res.body.error).toMatch(/Demo Medicine B/);
  expect(await stockOf(a.id)).toBe(10);expect(await stockOf(b.id)).toBe(2);
  expect((await call('get','pharmacy/sales')).body).toEqual([]);
 });

 it('validates sale requests and refuses inactive medicines',async()=>{
  const a=await addMed();
  await call('patch','medicines/'+a.id,{active:false});
  expect((await call('post','pharmacy/sales',{items:[{medicineId:a.id,quantity:1}]})).status).toBe(409);
  for(const items of [[],[{medicineId:a.id,quantity:0}],[{medicineId:a.id,quantity:1.5}],[{medicineId:'missing',quantity:1}],[{medicineId:a.id,quantity:1},{medicineId:a.id,quantity:1}]])
   expect([400,409]).toContain((await call('post','pharmacy/sales',{items})).status);
  expect((await call('post','pharmacy/sales',{patientId:'missing',items:[{medicineId:a.id,quantity:1}]})).status).toBe(400);
 });

 it('never sells more than the stock when sales happen at the same time',async()=>{
  const a=await addMed({stock:5});
  const r=await Promise.all([1,2,3].map(()=>call('post','pharmacy/sales',{items:[{medicineId:a.id,quantity:2}]})));
  expect(r.filter(x=>x.status===201)).toHaveLength(2);
  expect(await stockOf(a.id)).toBe(1);
 });

 it('keeps medicines and sales separate between organizations',async()=>{
  const a=await addMed();
  const other=await signIn('lab-b');
  expect((await call('get','medicines',undefined,other.a,other.c)).body).toEqual([]);
  expect((await call('put',`medicines/${a.id}/stock`,{quantity:1,reason:'Count'},other.a,other.c)).status).toBe(404);
  expect((await call('post','pharmacy/sales',{items:[{medicineId:a.id,quantity:1}]},other.a,other.c)).status).toBe(400);
  expect(await stockOf(a.id)).toBe(100);
 });
});

describe('medicine discount percent',()=>{
 it('stores a default discount, applies it at sale and lets each line override it',async()=>{
  const a=await addMed({price:100,discount:3});
  const b=await addMed({name:'Demo Medicine B',price:50});
  expect(a.discount).toBe(3);expect(b.discount).toBe(0);
  for(const bad of [-1,101,2.555,'5'])expect((await call('post','medicines',med({name:'Demo Bad',discount:bad}))).status).toBe(400);
  const sale=await call('post','pharmacy/sales',{items:[{medicineId:a.id,quantity:2},{medicineId:b.id,quantity:3,discount:10}]});
  expect(sale.status).toBe(201);
  expect(sale.body.items.map((i:any)=>[i.discount,i.lineTotal])).toEqual([[3,194],[10,135]]);
  expect(sale.body.total).toBe(329);
  expect((await call('post','pharmacy/sales',{items:[{medicineId:a.id,quantity:1,discount:150}]})).status).toBe(400);
  expect((await call('patch','medicines/'+a.id,{price:120,discount:12.5})).body).toMatchObject({price:120,discount:12.5});
 });

 it('can add imported quantities to medicines already in stock and update their price and discount',async()=>{
  const a=await addMed({price:100,stock:5});
  const rows=[{...med(),price:110,discount:2,stock:7},{...med({name:'Demo Medicine New'}),discount:1,stock:4}];
  const skip=(await call('post','medicines/import',{rows})).body;
  expect(skip.skipped).toHaveLength(1);expect(skip.created).toHaveLength(1);
  const add=(await call('post','medicines/import',{rows,existing:'add'})).body;
  expect(add.updated).toHaveLength(2);
  expect(await stockOf(a.id)).toBe(12);
  expect((await call('get','medicines')).body.find((m:any)=>m.id===a.id)).toMatchObject({price:110,discount:2});
  const moves=(await call('get',`medicines/${a.id}/movements`)).body;
  expect(moves.at(-1)).toMatchObject({type:'New stock received',change:7,reason:'Imported'});
  expect((await call('post','medicines/import',{rows,existing:'replace'})).status).toBe(400);
 });
});

describe('sell price, markup and barcodes',()=>{
 it('sells at retail price plus the markup unless a sell price is set',async()=>{
  await call('put','pharmacy/settings',{markup:10});
  const a=await addMed({price:200,discount:5});
  const b=await addMed({name:'Demo Medicine B',price:100,sellPrice:125});
  const sale=(await call('post','pharmacy/sales',{items:[{medicineId:a.id,quantity:1},{medicineId:b.id,quantity:2,discount:0}]})).body;
  expect(sale.items.map((i:any)=>[i.retailPrice,i.unitPrice,i.lineTotal])).toEqual([[200,220,209],[100,125,250]]);
  expect(sale.total).toBe(459);
  for(const bad of [-1,501,'5'])expect((await call('put','pharmacy/settings',{markup:bad})).status).toBe(400);
  expect((await call('post','medicines',med({name:'Demo Bad',sellPrice:0}))).status).toBe(400);
  // Resetting makes hand-set sell prices follow the markup again.
  expect((await call('put','pharmacy/settings',{markup:20,resetCustom:true})).body).toEqual({markup:20,reset:1});
  expect((await call('get','medicines')).body.find((m:any)=>m.id===b.id).sellPrice).toBeNull();
  expect((await call('get','pharmacy/settings')).body.markup).toBe(20);
 });

 it('finds medicines by barcode and keeps barcodes unique',async()=>{
  const a=await addMed({barcode:'8961234567890'});
  expect((await call('get','medicines/barcode/8961234567890')).body.id).toBe(a.id);
  expect((await call('get','medicines/barcode/0000000')).status).toBe(404);
  expect((await call('post','medicines',med({name:'Demo Other',barcode:'8961234567890'}))).status).toBe(409);
  expect((await call('post','medicines',med({name:'Demo Other',barcode:'bad code!'}))).status).toBe(400);
  const b=await addMed({name:'Demo Other'});
  expect((await call('patch','medicines/'+b.id,{barcode:'8961234567890'})).status).toBe(409);
  expect((await call('patch','medicines/'+b.id,{barcode:'ABC-123'})).body.barcode).toBe('ABC-123');
 });
});
