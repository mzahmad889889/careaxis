import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional names, phone numbers and identities used only for tests.
let store:MemoryStore,app:any,cookie:any;
async function signIn(tenant:string){
 const a=createApp(store,{email:`admin@${tenant}.test`,password:'Testing-password-123',tenant});
 const c=(await request(a).post('/api/login').send({email:`admin@${tenant}.test`,password:'Testing-password-123'})).headers['set-cookie'];
 return {a,c};
}
const call=(method:'get'|'post'|'patch',path:string,body?:object,a=app,c=cookie)=>{const r=(request(a) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const patient=(extra:object={})=>({name:'Example Patient',phone:'03001234567',age:40,sex:'Male',...extra});

beforeEach(async()=>{store=new MemoryStore();({a:app,c:cookie}=await signIn('lab-a'));});

describe('doctors',()=>{
 it('requires sign-in',async()=>{
  expect((await request(app).get('/api/doctors')).status).toBe(401);
  expect((await request(app).post('/api/doctors').send({name:'Dr Example'})).status).toBe(401);
 });

 it('adds doctors with validation, rejects duplicates and lists them by name',async()=>{
  const created=await call('post','doctors',{name:'  Dr Example Zahid ',specialty:' General medicine ',phone:'03001112222'});
  expect(created.status).toBe(201);
  expect(created.body).toMatchObject({name:'Dr Example Zahid',specialty:'General medicine',phone:'03001112222',active:true});
  await call('post','doctors',{name:'Dr Example Amna'});
  expect((await call('get','doctors')).body.map((d:any)=>d.name)).toEqual(['Dr Example Amna','Dr Example Zahid']);
  expect((await call('post','doctors',{name:'dr example zahid'})).status).toBe(409);
  for(const body of [{},{name:'D'},{name:'Dr X',phone:'12'},{name:'Dr X',specialty:'x'.repeat(61)},{name:'Dr X',extra:1}])
   expect((await call('post','doctors',body)).status).toBe(400);
 });

 it('edits and deactivates doctors without deleting them',async()=>{
  const id=(await call('post','doctors',{name:'Dr Example'})).body.id;
  const updated=await call('patch','doctors/'+id,{specialty:'Paediatrics',active:false});
  expect(updated.status).toBe(200);
  expect(updated.body).toMatchObject({id,specialty:'Paediatrics',active:false});
  expect((await call('patch','doctors/'+id,{id:'other'})).status).toBe(400);
  expect((await call('patch','doctors/'+id,{})).status).toBe(400);
  expect((await call('patch','doctors/missing',{active:true})).status).toBe(404);
 });
});

describe('assigning patients to doctors',()=>{
 it('assigns a doctor at registration and rejects unknown or inactive doctors',async()=>{
  const doctor=(await call('post','doctors',{name:'Dr Example'})).body;
  const registered=await call('post','patients',patient({doctorId:doctor.id}));
  expect(registered.status).toBe(201);
  expect(registered.body.doctorId).toBe(doctor.id);
  expect(registered.body.dedupe).toBeUndefined();
  expect((await call('post','patients',patient({name:'Other Patient',doctorId:'missing'}))).status).toBe(400);
  await call('patch','doctors/'+doctor.id,{active:false});
  expect((await call('post','patients',patient({name:'Third Patient',doctorId:doctor.id}))).status).toBe(400);
  // Registration without a doctor still works.
  expect((await call('post','patients',patient({name:'Fourth Patient'}))).body.doctorId).toBeNull();
 });

 it('reassigns or unassigns a patient',async()=>{
  const a=(await call('post','doctors',{name:'Dr Example A'})).body,b=(await call('post','doctors',{name:'Dr Example B'})).body;
  const p=(await call('post','patients',patient({doctorId:a.id}))).body;
  const moved=await call('patch','patients/'+p.id,{doctorId:b.id});
  expect(moved.status).toBe(200);
  expect(moved.body).toMatchObject({id:p.id,doctorId:b.id,name:'Example Patient'});
  expect(moved.body.dedupe).toBeUndefined();
  expect((await call('patch','patients/'+p.id,{doctorId:null})).body.doctorId).toBeNull();
  expect((await call('patch','patients/'+p.id,{doctorId:'missing'})).status).toBe(400);
  expect((await call('patch','patients/'+p.id,{name:'Changed'})).status).toBe(400);
  expect((await call('patch','patients/missing',{doctorId:b.id})).status).toBe(404);
 });

 it('keeps doctors and patients separate between organizations',async()=>{
  const doctor=(await call('post','doctors',{name:'Dr Example'})).body;
  const p=(await call('post','patients',patient())).body;
  const other=await signIn('lab-b');
  expect((await call('get','doctors',undefined,other.a,other.c)).body).toEqual([]);
  expect((await call('post','patients',patient({doctorId:doctor.id}),other.a,other.c)).status).toBe(400);
  expect((await call('patch','patients/'+p.id,{doctorId:null},other.a,other.c)).status).toBe(404);
  expect((await call('patch','doctors/'+doctor.id,{active:false},other.a,other.c)).status).toBe(404);
 });
});
