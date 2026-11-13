import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people, emails and passwords used only for tests.
const OWNER={email:'owner@example.test',password:'Owner-password-123'};
const PW='Staff-password-123';
let app:any,owner:any;
const login=async(email:string,password=PW)=>request(app).post('/api/login').send({email,password});
const cookieOf=(res:any)=>res.headers['set-cookie'];
const as=(cookie:any)=>({
 get:(p:string)=>request(app).get('/api/'+p).set('Cookie',cookie),
 post:(p:string,b:object={})=>request(app).post('/api/'+p).set('Cookie',cookie).send(b),
 put:(p:string,b:object={})=>request(app).put('/api/'+p).set('Cookie',cookie).send(b),
 patch:(p:string,b:object={})=>request(app).patch('/api/'+p).set('Cookie',cookie).send(b),
 del:(p:string)=>request(app).delete('/api/'+p).set('Cookie',cookie),
});
async function staff(role:string,name:string,extra:object={}){
 const email=`${name.toLowerCase().replace(/\s+/g,'.')}@example.test`;
 const res=await owner.post('users',{name,email,role,password:PW,...extra});
 expect(res.status).toBe(201);
 return {user:res.body,api:as(cookieOf(await login(email)))};
}

beforeEach(async()=>{
 app=createApp(new MemoryStore(),{...OWNER,tenant:'t'});
 owner=as(cookieOf(await login(OWNER.email,OWNER.password)));
});

describe('user accounts',()=>{
 it('lets the owner create users without exposing password hashes, and refuses weak or duplicate details',async()=>{
  const res=await owner.post('users',{name:'Example Reception',email:'Reception@Example.test',role:'reception',password:PW});
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({name:'Example Reception',email:'reception@example.test',role:'reception',active:true});
  expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  expect(JSON.stringify((await owner.get('users')).body)).not.toMatch(/passwordHash|scrypt/);
  for(const bad of [{password:'short'},{role:'superuser'},{email:'not-an-email'},{name:'A'},{extra:1}])
   expect((await owner.post('users',{name:'Example Other',email:'other@example.test',role:'lab',password:PW,...bad})).status).toBe(400);
  expect((await owner.post('users',{name:'Example Copy',email:'reception@example.test',role:'lab',password:PW})).status).toBe(409);
  expect((await owner.post('users',{name:'Example Owner Copy',email:OWNER.email,role:'lab',password:PW})).status).toBe(409);
 });

 it('creates a linked doctor record when a doctor user is added, and keeps the name in step',async()=>{
  const {user}=await staff('doctor','Dr Example Rehan',{specialty:'Paediatrics',phone:'03001234567'});
  const doctors=(await owner.get('doctors')).body;
  expect(doctors).toEqual([expect.objectContaining({id:user.doctorId,name:'Dr Example Rehan',specialty:'Paediatrics',active:true})]);
  await owner.patch('users/'+user.id,{name:'Dr Example Rehan Ali'});
  expect((await owner.get('doctors')).body[0].name).toBe('Dr Example Rehan Ali');
 });

 it('signs users in with their own password and reports their role and permissions',async()=>{
  const {api}=await staff('pharmacy','Example Pharmacist');
  const me=(await api.get('me')).body;
  expect(me).toMatchObject({name:'Example Pharmacist',email:'example.pharmacist@example.test',role:'pharmacy',owner:false});
  expect(me.capabilities).toContain('medicines.manage');
  expect(me.capabilities).not.toContain('users.manage');
  expect((await login('example.pharmacist@example.test','Wrong-password-1')).status).toBe(401);
  expect((await owner.get('me')).body).toMatchObject({role:'admin',owner:true});
 });

 it('ends sessions when a user is deactivated, their role changes or their password is reset',async()=>{
  const a=await staff('lab','Example Lab One');
  await owner.patch('users/'+a.user.id,{active:false});
  expect((await a.api.get('me')).status).toBe(401);
  expect((await login('example.lab.one@example.test')).status).toBe(401);
  await owner.patch('users/'+a.user.id,{active:true});

  const b=await staff('lab','Example Lab Two');
  await owner.patch('users/'+b.user.id,{role:'reception'});
  expect((await b.api.get('me')).status).toBe(401);
  expect((await as(cookieOf(await login('example.lab.two@example.test'))).get('me')).body.role).toBe('reception');

  const c=await staff('lab','Example Lab Three');
  expect((await owner.post(`users/${c.user.id}/password`,{password:'short'})).status).toBe(400);
  await owner.post(`users/${c.user.id}/password`,{password:'Brand-new-password-9'});
  expect((await c.api.get('me')).status).toBe(401);
  expect((await login('example.lab.three@example.test')).status).toBe(401);
  expect((await login('example.lab.three@example.test','Brand-new-password-9')).status).toBe(200);
 });

 it('lets users change their own password with the current one',async()=>{
  const {api}=await staff('accounts','Example Accountant');
  expect((await api.post('me/password',{currentPassword:'Wrong-password-1',newPassword:'Another-password-7'})).status).toBe(400);
  expect((await api.post('me/password',{currentPassword:PW,newPassword:'Another-password-7'})).status).toBe(200);
  expect((await login('example.accountant@example.test','Another-password-7')).status).toBe(200);
  expect((await owner.post('me/password',{currentPassword:OWNER.password,newPassword:'Another-password-7'})).status).toBe(400);
 });

 it('signs out the user’s other sessions after a password change, keeping the current one',async()=>{
  const {api}=await staff('accounts','Example Accountant');
  const other=as(cookieOf(await login('example.accountant@example.test')));
  expect((await other.get('me')).status).toBe(200);
  expect((await api.post('me/password',{currentPassword:PW,newPassword:'Another-password-7'})).status).toBe(200);
  expect((await other.get('me')).status).toBe(401);
  expect((await api.get('me')).status).toBe(200);
 });
});

describe('role permissions enforced by the server',()=>{
 it('limits each role to its own areas',async()=>{
  const rec=await staff('reception','Example Reception');
  const lab=await staff('lab','Example Lab');
  const ph=await staff('pharmacy','Example Pharmacist');
  const acc=await staff('accounts','Example Accountant');
  const patient={name:'Example Patient',sex:'Female',ageYears:30};
  expect((await rec.api.post('patients',patient)).status).toBe(201);
  expect((await ph.api.post('patients',{...patient,name:'Other'})).status).toBe(403);
  expect((await acc.api.post('patients',{...patient,name:'Other'})).status).toBe(403);
  expect((await ph.api.get('patients')).status).toBe(200);
  expect((await rec.api.get('medicines')).status).toBe(403);
  expect((await ph.api.post('medicines',{name:'Demo Medicine',form:'Tablet',price:5,stock:10})).status).toBe(201);
  expect((await lab.api.post('medicines',{name:'Demo Medicine 2',form:'Tablet',price:5,stock:10})).status).toBe(403);
  expect((await acc.api.get('accounting/summary?from=2026-01-01&to=2026-01-31')).status).toBe(200);
  expect((await ph.api.get('accounting/summary?from=2026-01-01&to=2026-01-31')).status).toBe(403);
  expect((await rec.api.post('catalog',{code:'demo',name:'Demo',department:'Demo',sample:'Demo sample',price:1,tat:'1 hour'})).status).toBe(403);
  for(const who of [rec,lab,ph,acc]){
   expect((await who.api.get('users')).status).toBe(403);
   expect((await who.api.post('doctors',{name:'Dr Sneaky'})).status).toBe(403);
  }
 });

 it('records the signed-in user as the actor',async()=>{
  const rec=await staff('reception','Example Reception');
  const p=(await rec.api.post('patients',{name:'Example Patient',sex:'Male',ageYears:40})).body;
  expect(p.createdBy).toBe('example.reception@example.test');
 });

 it('shows doctors only their assigned patients and lets them review only those results',async()=>{
  const docA=await staff('doctor','Dr Example A'),docB=await staff('doctor','Dr Example B');
  await owner.post('catalog',{code:'demo-test',name:'Demo Test',department:'Demo',sample:'Demo sample',price:100,tat:'1 hour'});
  const mine=(await owner.post('patients',{name:'Example Mine',sex:'Male',ageYears:40,doctorId:docA.user.doctorId})).body;
  const theirs=(await owner.post('patients',{name:'Example Theirs',sex:'Male',ageYears:41,doctorId:docB.user.doctorId})).body;
  const orderFor=async(p:any)=>{
   const o=(await owner.post('orders',{patientId:p.id,testIds:['demo-test']})).body;
   await owner.post(`samples/${o.sampleIds[0]}/collect`);await owner.patch('orders/'+o.id,{status:'Processing'});
   await owner.put(`orders/${o.id}/results`,{results:[{testId:'demo-test',parameter:'Demo',type:'text',value:'Demo finding'}]});
   return o;
  };
  const o1=await orderFor(mine),o2=await orderFor(theirs);
  expect((await docA.api.get('patients')).body.map((p:any)=>p.name)).toEqual(['Example Mine']);
  expect((await docA.api.get('orders')).body.map((o:any)=>o.id)).toEqual([o1.id]);
  expect((await docA.api.post(`orders/${o2.id}/verify`)).status).toBe(404);
  expect((await docA.api.get(`orders/${o2.id}/samples`)).status).toBe(404);
  const verified=await docA.api.post(`orders/${o1.id}/verify`);
  expect(verified.status).toBe(200);
  expect(verified.body.verifiedBy).toBe('dr.example.a@example.test');
  expect((await docA.api.post('patients',{name:'Example New',sex:'Male',ageYears:3})).status).toBe(403);
 });
});
