import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people and notes used only for tests.
const PW='Testing-password-123';
let store:MemoryStore,app:any,cookie:any,patientId:string,otherId:string,dentistId:string;
const call=(method:'get'|'post'|'put'|'patch',path:string,body?:object,c=cookie)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const loginAs=async(email:string,a=app)=>(await request(a).post('/api/login').send({email,password:PW})).headers['set-cookie'];

beforeEach(async()=>{
 store=new MemoryStore();
 app=createApp(store,{email:'admin@chart.test',password:PW,tenant:'chart',builtInStarter:true});
 cookie=await loginAs('admin@chart.test');
 // A dentist with a sign-in, and a general doctor.
 const user=(await call('post','users',{name:'Dr Example Dentist',email:'dentist@chart.test',role:'doctor',password:PW,specialty:'Dentist'})).body;
 dentistId=user.doctorId;
 const gp=(await call('post','doctors',{name:'Dr Example GP',specialty:'General Medicine'})).body;
 patientId=(await call('post','patients',{name:'Example Dental Patient',age:30,sex:'Female',doctorId:dentistId})).body.id;
 otherId=(await call('post','patients',{name:'Example Other Patient',age:40,sex:'Male',doctorId:gp.id})).body.id;
});

describe('tooth chart and treatment notes',()=>{
 it('records tooth status and notes, and keeps a history',async()=>{
  const empty=(await call('get',`patients/${patientId}/dental`)).body;
  expect(empty).toMatchObject({canEdit:true,dentist:{name:'Dr Example Dentist'},teeth:{},notes:[],treatments:[]});
  expect((await call('put',`patients/${patientId}/dental/teeth/36`,{status:'Decayed',note:'Distal cavity'})).body.teeth['36']).toMatchObject({status:'Decayed',note:'Distal cavity'});
  await call('put',`patients/${patientId}/dental/teeth/36`,{status:'Filled'});
  await call('put',`patients/${patientId}/dental/teeth/85`,{status:'Missing'});
  await call('put',`patients/${patientId}/dental/teeth/85`,{status:'Healthy'});
  const n=(await call('post',`patients/${patientId}/dental/notes`,{treatment:'Composite Filling',teeth:['36'],note:'Composite filling placed. Review in 6 months.'})).body;
  expect(n).toMatchObject({treatment:'Composite Filling',teeth:['36'],actorName:'Administrator'});
  const chart=(await call('get',`patients/${patientId}/dental`)).body;
  expect(Object.keys(chart.teeth)).toEqual(['36']);expect(chart.teeth['36'].status).toBe('Filled');
  expect(chart.history.map((h:any)=>[h.tooth,h.from,h.to])).toEqual([['85','Missing','Healthy'],['85','Healthy','Missing'],['36','Decayed','Filled'],['36','Healthy','Decayed']]);
  expect(chart.notes).toHaveLength(1);
 });

 it('records tooth surfaces with their condition',async()=>{
  const r=(await call('put',`patients/${patientId}/dental/teeth/16`,{status:'Decayed',surfaces:{O:'Decayed',D:'Decayed',M:''}})).body;
  expect(r.teeth['16']).toMatchObject({status:'Decayed',surfaces:{O:'Decayed',D:'Decayed'}});
  await call('put',`patients/${patientId}/dental/teeth/16`,{status:'Filled',surfaces:{O:'Filled',D:'Filled'}});
  // Surfaces alone keep a tooth on the chart even when its status is Healthy.
  await call('put',`patients/${patientId}/dental/teeth/11`,{status:'Healthy',surfaces:{B:'Fractured'}});
  const chart=(await call('get',`patients/${patientId}/dental`)).body;
  expect(chart.teeth['11']).toMatchObject({status:'Healthy',surfaces:{B:'Fractured'}});
  expect(chart.history[1]).toMatchObject({tooth:'16',surfacesFrom:'O Decayed, D Decayed',surfacesTo:'O Filled, D Filled'});
  expect(chart.surfaces).toEqual(['M','O','D','B','L']);
  for(const surfaces of [{X:'Filled'},{O:'Gold'},['O'],'O'])expect((await call('put',`patients/${patientId}/dental/teeth/16`,{status:'Filled',surfaces})).status).toBe(400);
  await call('put',`patients/${patientId}/dental/teeth/11`,{status:'Healthy',surfaces:{}});
  expect((await call('get',`patients/${patientId}/dental`)).body.teeth['11']).toBeUndefined();
 });

 it('refuses invalid teeth, statuses and notes',async()=>{
  for(const tooth of ['10','19','49','56','99','1','abc'])expect((await call('put',`patients/${patientId}/dental/teeth/${tooth}`,{status:'Filled'})).status,tooth).toBe(400);
  for(const body of [{status:'Gold'},{status:'Filled',note:'x'.repeat(201)},{status:'Filled',extra:1}])expect((await call('put',`patients/${patientId}/dental/teeth/11`,body)).status).toBe(400);
  for(const body of [{note:'x'},{note:'x'.repeat(2001)},{note:'Example',teeth:['11','11']},{note:'Example',teeth:['19']},{note:'Example',teeth:'11'},{note:'Example',extra:1}])
   expect((await call('post',`patients/${patientId}/dental/notes`,body)).status,JSON.stringify(body).slice(0,40)).toBe(400);
  expect((await call('put',`patients/${otherId}/dental/teeth/11`,{status:'Filled'})).status).toBe(400);
  expect((await call('get',`patients/${otherId}/dental`)).body).toMatchObject({canEdit:false,dentist:null});
 });

 it('lets the patient\'s dentist and administrators edit, and others only view',async()=>{
  const dentist=await loginAs('dentist@chart.test');
  expect((await call('put',`patients/${patientId}/dental/teeth/11`,{status:'Crown'},dentist)).status).toBe(200);
  expect((await call('post',`patients/${patientId}/dental/notes`,{note:'Crown fitted.'},dentist)).body.actorName).toBe('Dr Example Dentist');
  await call('post','users',{name:'Example Desk',email:'desk@chart.test',role:'reception',password:PW});
  await call('post','users',{name:'Example Other Doctor',email:'doc2@chart.test',role:'doctor',password:PW,specialty:'Dentist'});
  const desk=await loginAs('desk@chart.test'),doc2=await loginAs('doc2@chart.test');
  expect((await call('get',`patients/${patientId}/dental`,undefined,desk)).body).toMatchObject({canEdit:false,teeth:{'11':{status:'Crown'}}});
  expect((await call('put',`patients/${patientId}/dental/teeth/12`,{status:'Crown'},desk)).status).toBe(403);
  expect((await call('post',`patients/${patientId}/dental/notes`,{note:'Example note'},desk)).status).toBe(403);
  // Another dentist does not see this patient at all.
  expect((await call('get',`patients/${patientId}/dental`,undefined,doc2)).status).toBe(404);
  expect((await call('put',`patients/${patientId}/dental/teeth/12`,{status:'Crown'},doc2)).status).toBe(404);
  // Archived patients are read-only.
  await call('post',`patients/${patientId}/archive`,{});
  expect((await call('put',`patients/${patientId}/dental/teeth/12`,{status:'Crown'})).status).toBe(400);
  // Another workspace cannot reach the chart.
  const other=createApp(store,{email:'admin@other.test',password:PW,tenant:'other',builtInStarter:true}),oc=await loginAs('admin@other.test',other);
  expect((await request(other).get(`/api/patients/${patientId}/dental`).set('Cookie',oc)).status).toBe(404);
 });

 it('links billed treatments to teeth',async()=>{
  const c=await call('post','checkout',{patientId,dental:[{treatmentId:'composite-filling',teeth:['36','37'],quantity:2}]});
  expect(c.body.dental.items[0].teeth).toEqual(['36','37']);
  expect((await call('get',`patients/${patientId}/dental`)).body.treatments).toEqual([expect.objectContaining({name:'Composite Filling',teeth:['36','37'],quantity:2,number:c.body.dental.number})]);
  expect((await call('post','checkout',{patientId,dental:[{treatmentId:'composite-filling',teeth:['19']}]})).status).toBe(400);
 });
});
