import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people used only for tests. Prices are the clinic's own published list.
const PW='Testing-password-123';
let store:MemoryStore,app:any,cookie:any,patientId:string,otherPatient:string;
const call=(method:'get'|'post'|'patch',path:string,body?:object,c=cookie)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const loginAs=async(email:string,a=app)=>(await request(a).post('/api/login').send({email,password:PW})).headers['set-cookie'];
const today=new Date().toISOString().slice(0,10);

beforeEach(async()=>{
 store=new MemoryStore();
 app=createApp(store,{email:'admin@dent.test',password:PW,tenant:'dent',builtInStarter:true});
 cookie=await loginAs('admin@dent.test');
 const dentist=(await call('post','doctors',{name:'Dr Example Dentist',specialty:'Dentist'})).body;
 const gp=(await call('post','doctors',{name:'Dr Example GP',specialty:'General Medicine'})).body;
 patientId=(await call('post','patients',{name:'Example Dental Patient',age:30,sex:'Female',doctorId:dentist.id})).body.id;
 otherPatient=(await call('post','patients',{name:'Example Other Patient',age:40,sex:'Male',doctorId:gp.id})).body.id;
});

describe('dental treatments',()=>{
 it('loads the price list once into every clinic, with promo and earlier prices',async()=>{
  const [a,b]=await Promise.all([call('get','dental/treatments'),call('get','dental/treatments')]);
  expect(a.body).toHaveLength(19);expect(b.body).toHaveLength(19);
  const by=(id:string)=>a.body.find((x:any)=>x.id===id);
  expect(by('scaling-polishing')).toMatchObject({price:3000,originalPrice:4500,active:true});
  expect(by('surgical-extraction')).toMatchObject({price:null,minPrice:7000,maxPrice:12000});
  expect(by('bridge').options.map((o:any)=>[o.id,o.price])).toEqual([['pfm',7500],['zirconia',17000]]);
  expect(by('consultation-xray').price).toBe(0);
  expect(by('annual-care-plan')).toMatchObject({kind:'package',price:5000});
  // Another clinic gets its own copy.
  const other=createApp(store,{email:'admin@other.test',password:PW,tenant:'other',builtInStarter:true}),oc=await loginAs('admin@other.test',other);
  await request(other).patch('/api/dental/treatments/veneer').set('Cookie',oc).send({price:20000});
  expect((await call('get','dental/treatments')).body.find((x:any)=>x.id==='veneer').price).toBe(22000);
 });

 it('bills treatments for a dentist patient with saving, ranges, options, quantity and discounts',async()=>{
  const c=await call('post','checkout',{patientId,amount:30000,method:'Cash',dental:[
   {treatmentId:'scaling-polishing'},
   {treatmentId:'surgical-extraction',price:9000},
   {treatmentId:'bridge',optionId:'zirconia',quantity:3,discountType:'percent',discount:10},
   {treatmentId:'consultation-xray'},
  ]});
  expect(c.status).toBe(201);
  const d=c.body.dental;
  expect(d.number).toMatch(/^DEN-/);expect(d.doctorName).toBe('Dr Example Dentist');
  expect(d.items.map((x:any)=>[x.name,x.option,x.unitPrice,x.quantity,x.lineTotal,x.saving])).toEqual([
   ['Scaling & Polishing','',3000,1,3000,1500],['Surgical Extraction','',9000,1,9000,0],['Bridge','Zirconia crown',17000,3,45900,20100],['Dental Consultation + X-Ray','',0,1,0,0]]);
  expect(d.total).toBe(57900);expect(c.body.dentalPaid).toBe(30000);
  const s=(await call('get',`accounting/summary?from=${today}&to=${today}&tzOffset=0`)).body;
  expect(s.income.dental).toBe(57900);
  expect(s.outstanding.items.find((x:any)=>x.sourceType==='dental').due).toBe(27900);
  // The rest shows on the Sell screen and can be paid with a discount later.
  const open=(await call('get',`patients/${patientId}/bills`)).body.find((x:any)=>x.sourceType==='dental');
  expect(open).toMatchObject({label:'Dental treatment',due:27900});
  expect((await call('post','checkout',{patientId,amount:27000,method:'Cash',bills:[{sourceType:'dental',id:d.id,discountType:'amount',discount:900}]})).body.bills[0]).toMatchObject({due:27000,paidNow:27000});
 });

 it('refuses dental lines for other patients and invalid lines, saving nothing',async()=>{
  expect((await call('post','checkout',{patientId:otherPatient,dental:[{treatmentId:'scaling-polishing'}]})).status).toBe(400);
  expect((await call('post','checkout',{dental:[{treatmentId:'scaling-polishing'}]})).status).toBe(400);
  for(const line of [{treatmentId:'nope'},{treatmentId:'surgical-extraction'},{treatmentId:'surgical-extraction',price:6999},{treatmentId:'surgical-extraction',price:12001},{treatmentId:'bridge'},{treatmentId:'bridge',optionId:'gold'},
   {treatmentId:'scaling-polishing',price:1},{treatmentId:'scaling-polishing',quantity:11},{treatmentId:'veneer',quantity:33},{treatmentId:'scaling-polishing',discount:101},{treatmentId:'scaling-polishing',discountType:'amount',discount:3000.01},{treatmentId:'scaling-polishing',extra:1}])
   expect((await call('post','checkout',{patientId,dental:[line]})).status,JSON.stringify(line)).toBe(400);
  await call('patch','dental/treatments/veneer',{active:false});
  expect((await call('post','checkout',{patientId,dental:[{treatmentId:'veneer'}]})).status).toBe(400);
  expect(await store.list('dentalBills','dent')).toEqual([]);
 });

 it('lets administrators edit the list and others only read it',async()=>{
  expect((await call('post','dental/treatments',{name:'Example Whitening',price:6000,originalPrice:8000})).body).toMatchObject({kind:'treatment',price:6000,active:true});
  for(const bad of [{name:'X',price:1},{name:'Example A'},{name:'Example B',price:5,minPrice:1,maxPrice:9},{name:'Example C',minPrice:9,maxPrice:9},{name:'Example D',price:5,originalPrice:4},{name:'Example E',options:[{name:'A',price:-1}]},{name:'Scaling & Polishing',price:1},{name:'Example F',price:1,extra:1}])
   expect((await call('post','dental/treatments',bad)).status,JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
  expect((await call('patch','dental/treatments/root-canal',{price:9000,originalPrice:12000})).body).toMatchObject({price:9000,originalPrice:12000});
  expect((await call('patch','dental/treatments/root-canal',{minPrice:8000,maxPrice:10000})).status).toBe(400);
  await call('post','users',{name:'Example Desk',email:'desk@dent.test',role:'reception',password:PW});
  const desk=await loginAs('desk@dent.test');
  expect((await call('get','dental/treatments',undefined,desk)).status).toBe(200);
  expect((await call('patch','dental/treatments/root-canal',{price:1},desk)).status).toBe(403);
  expect((await call('post','dental/treatments',{name:'Example G',price:1},desk)).status).toBe(403);
 });
});
