import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional names, numbers and identities used only for tests.
let app:any,cookie:any;
const register=(body:object)=>request(app).post('/api/patients').set('Cookie',cookie).send(body);
const base={name:'Example Patient',sex:'Female',ageYears:34};
const isoDaysAgo=(years:number)=>{const d=new Date();d.setUTCFullYear(d.getUTCFullYear()-years);return d.toISOString().slice(0,10);};

beforeEach(async()=>{
 app=createApp(new MemoryStore(),{email:'admin@example.test',password:'Testing-password-123',tenant:'t'});
 cookie=(await request(app).post('/api/login').send({email:'admin@example.test',password:'Testing-password-123'})).headers['set-cookie'];
});

describe('patient registration',()=>{
 it('stores the full registration form with normalised values',async()=>{
  const res=await register({...base,name:'  Example   Patient ',ageMonths:4,phone:'03001234567',whatsapp:'+923001234567',email:' Example@Example.test ',cnic:'1234512345671',passport:'ab1234567',guardianName:' Example Guardian ',address:' House 1, Demo Street '});
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({name:'Example Patient',sex:'Female',age:34,ageYears:34,ageMonths:4,ageDays:0,dob:null,phone:'03001234567',whatsapp:'+923001234567',email:'example@example.test',cnic:'12345-1234567-1',passport:'AB1234567',guardianName:'Example Guardian',address:'House 1, Demo Street',doctorId:null});
  expect(res.body.mrn).toMatch(/^CA-/);
  expect(res.body.dedupe).toBeUndefined();
 });

 it('makes phone optional and accepts infants by months or days',async()=>{
  expect((await register({name:'Example Infant',sex:'Male',ageMonths:3})).body).toMatchObject({age:0,ageYears:0,ageMonths:3,phone:''});
  expect((await register({name:'Example Newborn',sex:'Female',ageDays:6})).body).toMatchObject({age:0,ageDays:6});
 });

 it('derives the age from a date of birth and rejects impossible dates',async()=>{
  const res=await register({name:'Example Adult',sex:'Male',dob:isoDaysAgo(40)});
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({dob:isoDaysAgo(40),age:40,ageYears:40,ageMonths:0,ageDays:0});
  const tomorrow=new Date(Date.now()+86_400_000).toISOString().slice(0,10);
  for(const dob of [tomorrow,'1850-01-01','2020-02-30','12/01/2020'])expect((await register({name:'Example Bad',sex:'Male',dob})).status).toBe(400);
 });

 it('accepts the older single age field from earlier clients',async()=>{
  expect((await register({name:'Example Legacy',sex:'Other',age:52,phone:'03007654321'})).body).toMatchObject({age:52,ageYears:52});
 });

 it('rejects missing or invalid details and unknown fields',async()=>{
  const invalid=[
   {...base,name:'A'},{...base,sex:'Unknown'},{name:'Example',sex:'Male'},{...base,ageYears:0},
   {...base,ageYears:121},{...base,ageMonths:12},{...base,ageDays:31},{...base,ageYears:2.5},
   {...base,phone:'12'},{...base,whatsapp:'abc'},{...base,email:'not-an-email'},{...base,cnic:'123'},
   {...base,passport:'!!'},{...base,address:'x'.repeat(201)},{...base,bloodGroup:'O+'},
  ];
  for(const body of invalid)expect((await register(body)).status).toBe(400);
 });

 it('detects duplicates by name and phone, or by CNIC',async()=>{
  expect((await register({...base,phone:'03001234567'})).status).toBe(201);
  expect((await register({...base,name:'example patient',phone:'03001234567'})).status).toBe(409);
  expect((await register({...base,name:'Other Example',cnic:'12345-1234567-1'})).status).toBe(201);
  expect((await register({...base,name:'Third Example',cnic:'1234512345671'})).status).toBe(409);
  // Without phone or CNIC there is nothing reliable to compare; the web form warns about similar names instead.
  expect((await register({...base,name:'No Contact'})).status).toBe(201);
  expect((await register({...base,name:'No Contact'})).status).toBe(201);
 });
});

describe('editing a patient',()=>{
 const edit=(id:string,body:object)=>request(app).put('/api/patients/'+id).set('Cookie',cookie).send(body);
 it('updates details, keeps the MR number and registration date, and records what changed',async()=>{
  const p=(await register({...base,phone:'03001234567'})).body;
  const res=await edit(p.id,{...base,name:'Example Patient Corrected',ageYears:35,phone:'03001234567',email:'new@example.test',mrn:'CA-HACKED',createdAt:'2000-01-01'});
  expect(res.status).toBe(400); // mrn and createdAt are not editable fields
  const ok=await edit(p.id,{...base,name:'Example Patient Corrected',ageYears:35,phone:'03001234567',email:'new@example.test'});
  expect(ok.status).toBe(200);
  expect(ok.body).toMatchObject({id:p.id,mrn:p.mrn,createdAt:p.createdAt,name:'Example Patient Corrected',age:35,email:'new@example.test',updatedBy:'admin@example.test'});
  expect(ok.body.dedupe).toBeUndefined();
  expect(ok.body.history.at(-1).changes).toMatchObject({name:{from:'Example Patient',to:'Example Patient Corrected'},ageYears:{from:34,to:35},email:{from:'',to:'new@example.test'}});
  const listed=(await request(app).get('/api/patients').set('Cookie',cookie)).body.find((x:any)=>x.id===p.id);
  expect(listed.name).toBe('Example Patient Corrected');
 });

 it('applies the duplicate rules against other patients only, and frees the old name and phone',async()=>{
  const a=(await register({...base,name:'Example A',phone:'03001111111',cnic:'11111-1111111-1'})).body;
  const b=(await register({...base,name:'Example B',phone:'03002222222'})).body;
  expect((await edit(a.id,{...base,name:'Example A',phone:'03001111111',cnic:'11111-1111111-1',ageYears:40})).status).toBe(200);
  expect((await edit(b.id,{...base,name:'Example A',phone:'03001111111'})).status).toBe(409);
  expect((await edit(b.id,{...base,name:'Example B',cnic:'1111111111111'})).status).toBe(409);
  // Changing A's phone releases the old name+phone combination for a new registration.
  expect((await edit(a.id,{...base,name:'Example A',phone:'03009999999',cnic:'11111-1111111-1'})).status).toBe(200);
  expect((await register({...base,name:'Example A',phone:'03001111111'})).status).toBe(201);
 });

 it('validates edits like registration and rejects unknown patients',async()=>{
  const p=(await register(base)).body;
  for(const body of [{...base,name:'A'},{...base,ageYears:0},{...base,email:'bad'},{...base,doctorId:'missing'}])expect((await edit(p.id,body)).status).toBe(400);
  expect((await edit('missing',base)).status).toBe(404);
  expect((await request(app).put('/api/patients/'+p.id).send(base)).status).toBe(401);
 });
});

describe('deleting and archiving patients',()=>{
 const del=(id:string)=>request(app).delete('/api/patients/'+id).set('Cookie',cookie);
 const call=(p:string,b:object={})=>request(app).post('/api/'+p).set('Cookie',cookie).send(b);
 it('permanently deletes a patient with no orders, sales or payments',async()=>{
  const p=(await register(base)).body;
  expect((await del(p.id)).status).toBe(200);
  expect((await request(app).get('/api/patients').set('Cookie',cookie)).body.find((x:any)=>x.id===p.id)).toBeUndefined();
  expect((await del(p.id)).status).toBe(404);
 });

 it('refuses to delete a patient with records, offers archive, and blocks new orders while archived',async()=>{
  await call('catalog',{code:'demo-test',name:'Demo Test',department:'Demo',sample:'Demo sample',price:100,tat:'1 hour'});
  const p=(await register(base)).body;
  expect((await call('orders',{patientId:p.id,testIds:['demo-test']})).status).toBe(201);
  const refused=await del(p.id);
  expect(refused.status).toBe(409);
  expect(refused.body.error).toMatch(/archive/i);
  const archived=await call(`patients/${p.id}/archive`,{reason:'Duplicate registration'});
  expect(archived.body).toMatchObject({archived:true,archivedBy:'admin@example.test',archiveReason:'Duplicate registration'});
  expect((await call('orders',{patientId:p.id,testIds:['demo-test']})).status).toBe(400);
  expect((await call(`patients/${p.id}/restore`)).body.archived).toBe(false);
  expect((await call('orders',{patientId:p.id,testIds:['demo-test']})).status).toBe(201);
 });
});
