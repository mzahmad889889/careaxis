import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

let app:ReturnType<typeof createApp>,owner:ReturnType<typeof as>;
const OWNER={email:'owner@example.test',password:'Owner-password-123'};
const PW='Staff-password-123';
const login=async(email:string,password=PW)=>request(app).post('/api/login').send({email,password});
const cookieOf=(res:any)=>res.headers['set-cookie'];
const as=(cookie:any)=>({
 get:(p:string)=>request(app).get('/api/'+p).set('Cookie',cookie),
 post:(p:string,b:object={})=>request(app).post('/api/'+p).set('Cookie',cookie).send(b),
 put:(p:string,b:object={})=>request(app).put('/api/'+p).set('Cookie',cookie).send(b),
 patch:(p:string,b:object={})=>request(app).patch('/api/'+p).set('Cookie',cookie).send(b),
});
async function staff(role:string,name:string){
 const email=`${name.toLowerCase().replace(/\s+/g,'.')}@example.test`;
 const res=await owner.post('users',{name,email,role,password:PW});
 expect(res.status).toBe(201);
 return {user:res.body,api:as(cookieOf(await login(email)))};
}
const types=async(api:ReturnType<typeof as>)=>(await api.get('notifications')).body.items.map((n:any)=>n.type);

let doc:any,other:any,lab:any,ph:any,rec:any,mine:any,theirs:any,medicine:any;
beforeEach(async()=>{
 app=createApp(new MemoryStore(),{...OWNER,tenant:'t'});
 owner=as(cookieOf(await login(OWNER.email,OWNER.password)));
 doc=await staff('doctor','Dr Example A');other=await staff('doctor','Dr Example B');
 lab=await staff('lab','Example Lab');ph=await staff('pharmacy','Example Pharmacist');rec=await staff('reception','Example Reception');
 await owner.post('catalog',{code:'demo-test',name:'Demo Test',department:'Demo',sample:'Demo sample',price:100,tat:'1 hour'});
 medicine=(await owner.post('medicines',{name:'Demo Medicine',form:'Tablet',price:5,stock:20,reorderLevel:5})).body;
 await owner.put('pharmacy/settings',{markup:0});
 mine=(await rec.api.post('patients',{name:'Example Mine',sex:'Male',ageYears:40,doctorId:doc.user.doctorId})).body;
 theirs=(await rec.api.post('patients',{name:'Example Theirs',sex:'Female',ageYears:41,doctorId:other.user.doctorId})).body;
});

describe('doctor suggestions',()=>{
 it('lets the assigned doctor suggest tests and medicines, and tells the laboratory and pharmacy',async()=>{
  const res=await doc.api.post(`patients/${mine.id}/suggestions`,{testIds:['demo-test'],medicines:[{medicineId:medicine.id,quantity:10,instructions:'As written by the doctor'},{name:'Medicine not in stock'}],note:'Example note'});
  expect(res.status).toBe(201);
  expect(res.body.map((s:any)=>s.type)).toEqual(['tests','medicines']);
  expect(res.body[1].medicines).toEqual([expect.objectContaining({medicineId:medicine.id,name:'Demo Medicine',quantity:10,instructions:'As written by the doctor'}),expect.objectContaining({medicineId:null,name:'Medicine not in stock',quantity:null,instructions:''})]);
  expect(await types(lab.api)).toEqual(['suggestion.tests']);
  expect(await types(ph.api)).toEqual(['suggestion.medicines']);
  expect((await lab.api.get('suggestions?type=tests&status=Pending')).body).toHaveLength(1);
 });

 it('refuses suggestions for other doctors’ patients, from other roles, and invalid input',async()=>{
  expect((await doc.api.post(`patients/${theirs.id}/suggestions`,{testIds:['demo-test']})).status).toBe(404);
  expect((await lab.api.post(`patients/${mine.id}/suggestions`,{testIds:['demo-test']})).status).toBe(403);
  for(const bad of [{},{testIds:['missing']},{medicines:[{name:'x'}]},{medicines:[{name:'Valid name',quantity:0}]},{testIds:['demo-test'],extra:1},{medicines:[{medicineId:'missing'}]}])
   expect((await doc.api.post(`patients/${mine.id}/suggestions`,bad)).status).toBe(400);
  expect((await doc.api.get('suggestions')).body).toEqual([]);
 });

 it('marks a suggestion done when a lab order or sale is created from it, once',async()=>{
  const [tests,meds]=(await doc.api.post(`patients/${mine.id}/suggestions`,{testIds:['demo-test'],medicines:[{medicineId:medicine.id,quantity:2}]})).body;
  expect((await lab.api.post('orders',{patientId:theirs.id,testIds:['demo-test'],suggestionId:tests.id})).status).toBe(400);
  const order=await lab.api.post('orders',{patientId:mine.id,testIds:['demo-test'],suggestionId:tests.id});
  expect(order.status).toBe(201);
  expect((await lab.api.post('orders',{patientId:mine.id,testIds:['demo-test'],suggestionId:tests.id})).status).toBe(409);
  const sale=await ph.api.post('pharmacy/sales',{patientId:mine.id,items:[{medicineId:medicine.id,quantity:2}],suggestionId:meds.id});
  expect(sale.status).toBe(201);
  const all=(await doc.api.get('suggestions')).body;
  expect(all.find((s:any)=>s.id===tests.id)).toMatchObject({status:'Done',orderId:order.body.id});
  expect(all.find((s:any)=>s.id===meds.id)).toMatchObject({status:'Done',saleId:sale.body.id});
 });

 it('lets the doctor cancel a pending suggestion',async()=>{
  const [s]=(await doc.api.post(`patients/${mine.id}/suggestions`,{testIds:['demo-test']})).body;
  expect((await other.api.post(`suggestions/${s.id}/cancel`)).status).toBe(404);
  expect((await doc.api.post(`suggestions/${s.id}/cancel`,{reason:'Not needed'})).body.status).toBe('Cancelled');
  expect((await doc.api.post(`suggestions/${s.id}/cancel`)).status).toBe(409);
 });
});

describe('patient record',()=>{
 it('shows lab and pharmacy history, with pharmacy prices only for roles that see sales',async()=>{
  await rec.api.post('orders',{patientId:mine.id,testIds:['demo-test']});
  await ph.api.post('pharmacy/sales',{patientId:mine.id,items:[{medicineId:medicine.id,quantity:1}]});
  const forLab=(await lab.api.get(`patients/${mine.id}/record`)).body;
  expect(forLab.patient.name).toBe('Example Mine');
  expect(forLab.orders).toHaveLength(1);
  expect(forLab.sales[0].items[0]).toEqual({medicineId:medicine.id,name:'Demo Medicine',strength:'',form:'Tablet',quantity:1});
  expect(JSON.stringify(forLab.sales)).not.toMatch(/price|total/i);
  expect((await ph.api.get(`patients/${mine.id}/record`)).body.sales[0].total).toBe(5);
  expect((await ph.api.get(`patients/${mine.id}/record`)).body.orders).toBeNull();
  const forDoctor=(await doc.api.get(`patients/${mine.id}/record`)).body;
  expect(forDoctor.orders).toHaveLength(1);
  expect(forDoctor.sales[0].items[0].name).toBe('Demo Medicine');
  expect((await doc.api.get(`patients/${theirs.id}/record`)).status).toBe(404);
 });
});

describe('notifications',()=>{
 it('tells a doctor when a patient is assigned and when results are ready or verified',async()=>{
  expect(await types(doc.api)).toEqual(['patient.assigned']);
  const p=(await rec.api.post('patients',{name:'Example Later',sex:'Male',ageYears:30})).body;
  await rec.api.patch('patients/'+p.id,{doctorId:doc.user.doctorId});
  await rec.api.patch('patients/'+p.id,{doctorId:doc.user.doctorId});
  expect(await types(doc.api)).toEqual(['patient.assigned','patient.assigned']);
  const o=(await lab.api.post('orders',{patientId:mine.id,testIds:['demo-test']})).body;
  await lab.api.post(`samples/${o.sampleIds[0]}/collect`);await lab.api.patch('orders/'+o.id,{status:'Processing'});
  await lab.api.put(`orders/${o.id}/results`,{results:[{testId:'demo-test',parameter:'Demo',type:'text',value:'Demo finding'}]});
  await doc.api.post(`orders/${o.id}/verify`);
  const items=(await doc.api.get('notifications')).body.items;
  expect(items.slice(0,2).map((n:any)=>n.type)).toEqual(['results.verified','results.review']);
  expect(items[0]).toMatchObject({orderId:o.id,patientId:mine.id,params:{patientName:'Example Mine',orderNumber:o.number}});
  expect(await types(other.api)).toEqual(['patient.assigned']);
 });

 it('tells pharmacists once when stock drops to the reorder level',async()=>{
  await ph.api.post('pharmacy/sales',{items:[{medicineId:medicine.id,quantity:10}]});
  expect(await types(ph.api)).toEqual([]);
  await ph.api.post('pharmacy/sales',{items:[{medicineId:medicine.id,quantity:6}]});
  await ph.api.post('pharmacy/sales',{items:[{medicineId:medicine.id,quantity:1}]});
  const items=(await ph.api.get('notifications')).body.items;
  expect(items).toEqual([expect.objectContaining({type:'stock.low',medicineId:medicine.id,params:{medicine:'Demo Medicine',stock:4}})]);
 });

 it('marks only the user’s own notifications as read',async()=>{
  const n=(await doc.api.get('notifications')).body;
  expect(n.unread).toBe(1);
  await other.api.post('notifications/read',{ids:[n.items[0].id]});
  expect((await doc.api.get('notifications')).body.unread).toBe(1);
  expect((await doc.api.post('notifications/read',{ids:'all'})).status).toBe(400);
  await doc.api.post('notifications/read',{ids:[n.items[0].id]});
  expect((await doc.api.get('notifications')).body.unread).toBe(0);
  await other.api.post('notifications/read');
  expect((await other.api.get('notifications')).body.unread).toBe(0);
 });
});
