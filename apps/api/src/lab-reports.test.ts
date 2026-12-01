import request from 'supertest';
import {randomUUID} from 'node:crypto';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people, prices and values used only for tests.
const PW='Testing-password-123';
let store:MemoryStore,app:any,cookie:any,patientId:string;
const call=(method:'get'|'post'|'put'|'patch',path:string,body?:object,c=cookie)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const loginAs=async(email:string,a=app)=>(await request(a).post('/api/login').send({email,password:PW})).headers['set-cookie'];
const staff=async(role:string,extra:object={})=>{await call('post','users',{name:'Example '+role,email:role+'@lab.test',role,password:PW,...extra});return loginAs(role+'@lab.test');};
const urea={testId:'urea',section:'RENAL FUNCTION TEST',parameter:'Urea',type:'numeric',value:50,unit:'mg/dL',reference:'15 - 45',low:15,high:45};
const body=(over:object={})=>({requestId:randomUUID(),patientId,testIds:['urea'],results:[urea],...over});

beforeEach(async()=>{
 store=new MemoryStore();
 app=createApp(store,{email:'admin@lab.test',password:PW,tenant:'lab',builtInStarter:true});
 cookie=await loginAs('admin@lab.test');
 patientId=(await call('post','patients',{name:'Example Patient',age:30,sex:'Male'})).body.id;
});

describe('one-screen lab report',()=>{
 it('lets a reviewer enter, verify and bill a report in one step, also without a price',async()=>{
  const r=await call('post','lab-reports',body({verify:true,notes:' Example note ',sampleLabel:'07'}));
  expect(r.status).toBe(201);
  expect(r.body).toMatchObject({status:'Verified',total:0,unpriced:['Urea'],sampleLabel:'07',reportNotes:'Example note',verifiedBy:'admin@lab.test',patientName:'Example Patient'});
  expect(r.body.results[0].flag).toBe('High');
  expect(r.body.tests[0].template.title).toBe('Urea');
  expect((await call('get',`patients/${patientId}/bills`)).body).toEqual([]);
  // A priced test is billed as usual.
  await call('patch','catalog/urea',{price:400});
  const priced=(await call('post','lab-reports',body({verify:true}))).body;
  expect(priced.total).toBe(400);expect(priced.unpriced).toBeUndefined();
  expect((await call('get',`patients/${patientId}/bills`)).body.map((b:any)=>b.due)).toEqual([400]);
 });

 it('keeps ordinary orders priced, and repeats of one request create one report',async()=>{
  expect((await call('post','orders',{patientId,testIds:['urea']})).status).toBe(400);
  const b=body();
  const [x,y]=await Promise.all([call('post','lab-reports',b),call('post','lab-reports',b)]);
  expect([x.status,y.status].sort()).toEqual([200,201]);expect(x.body.id).toBe(y.body.id);
  expect((await call('get','orders')).body).toHaveLength(1);
  const other=(await call('post','patients',{name:'Example Other',age:40,sex:'Female'})).body.id;
  expect((await call('post','lab-reports',{...b,patientId:other})).status).toBe(409);
 });

 it('follows the report forms for profiles, keeping clinic edits',async()=>{
  const packs=(await call('get','lab-packages')).body,byId=(id:string)=>packs.find((p:any)=>p.id===id);
  expect(byId('lft').testIds).toEqual(['bilirubin-total','alt-sgpt','ast-sgot']);
  expect(byId('lipid-profile').testIds).toEqual(['cholesterol','triglycerides','hdl','ldl']);
  expect(byId('sbr')).toMatchObject({price:null,testIds:['bilirubin-total','bilirubin-direct','bilirubin-indirect'],reportTitle:'Serum Bilirubin (SBR)'});
  const crp=(await call('get','catalog')).body.find((x:any)=>x.id==='crp-quantitative');
  expect(crp.template.sections[0].rows[0]).toEqual({parameter:'C-Reactive Protein (CRP)',reference:'',unit:''});
  const r=(await call('post','lab-reports',body({testIds:[],packageIds:['rft'],results:[urea,{testId:'creatinine',parameter:'Creatinine',type:'numeric',value:1}]}))).body;
  expect(r.packages[0]).toMatchObject({id:'rft',price:0,reportTitle:'Renal Function Tests (RFTs)'});
 });

 it('updates an older workspace once: price kept, edited package and edited CRP template left alone',async()=>{
  await call('get','lab-packages');
  // Back to the older list: LFT with Direct Bilirubin at a set price, Lipid Profile changed by the clinic.
  await store.remove('labStarter','lab','profiles-v1');await store.remove('labPackages','lab','sbr');
  const at='2026-11-24T00:00:00Z',old=['bilirubin-total','bilirubin-direct','alt-sgpt','ast-sgot'];
  await store.update('labPackages','lab','lft',{testIds:old,price:1500,reportTitle:undefined,history:[{at,action:'Added from the starter list'},{at,changes:{price:{from:null,to:1500},testIds:{from:old,to:old}}}]});
  await store.update('labPackages','lab','lipid-profile',{testIds:['hdl'],history:[{at,changes:{testIds:{from:['hdl','ldl'],to:['hdl']}}}]});
  const own={title:'CRP (own)',sections:[{name:'',rows:[{parameter:'CRP',reference:'Less than 6',unit:'mg/L'}]}]};
  await store.update('catalog','lab','crp-quantitative',{template:own});
  const packs=(await call('get','lab-packages')).body;
  expect(packs.find((p:any)=>p.id==='lft')).toMatchObject({price:1500,testIds:['bilirubin-total','alt-sgpt','ast-sgot'],reportTitle:'Liver Function Tests (LFTs)'});
  expect(packs.find((p:any)=>p.id==='lipid-profile').testIds).toEqual(['hdl']);
  expect(packs.filter((p:any)=>p.id==='sbr')).toHaveLength(1);
  expect((await call('get','catalog')).body.find((x:any)=>x.id==='crp-quantitative').template).toEqual(own);
 });

 it('follows roles: lab staff save for review, doctors only for their own patients, others are refused',async()=>{
  const lab=await staff('lab'),reception=await staff('reception'),accounts=await staff('accounts'),pharmacy=await staff('pharmacy'),doctor=await staff('doctor');
  expect((await call('post','lab-reports',body({verify:true}),lab)).status).toBe(403);
  const saved=await call('post','lab-reports',body(),lab);
  expect(saved.body).toMatchObject({status:'Review'});expect(saved.body.verifiedAt).toBeUndefined();
  for(const c of [reception,accounts,pharmacy])expect((await call('post','lab-reports',body(),c)).status).toBe(403);
  expect((await call('post','lab-reports',body({verify:true}),doctor)).status).toBe(404);
  const me=(await call('get','me',undefined,doctor)).body;
  await call('patch','patients/'+patientId,{doctorId:me.doctorId});
  expect((await call('post','lab-reports',body({verify:true}),doctor)).body.status).toBe('Verified');
  // The saved report can be verified, or returned and corrected, like any other.
  expect((await call('post',`orders/${saved.body.id}/return`,{reason:'Check value'},doctor)).body.status).toBe('Processing');
  expect((await call('put',`orders/${saved.body.id}/results`,{results:[{...urea,value:40}]},lab)).body.status).toBe('Review');
  expect((await call('post',`orders/${saved.body.id}/verify`,{},doctor)).body.status).toBe('Verified');
  // Another workspace cannot use this patient.
  const other=createApp(store,{email:'admin@other.test',password:PW,tenant:'other',builtInStarter:true}),oc=await loginAs('admin@other.test',other);
  expect((await request(other).post('/api/lab-reports').set('Cookie',oc).send(body())).status).toBe(404);
 });

 it('refuses invalid reports and saves nothing',async()=>{
  const day=86_400_000,iso=(ms:number)=>new Date(Date.now()+ms).toISOString();
  for(const bad of [{requestId:'x'},{testIds:[]},{testIds:['nope']},{testIds:['urea','urea']},{results:[]},{results:[{...urea,testId:'hdl'}]},{results:[urea,urea]},{collectedAt:iso(day)},{collectedAt:iso(-40*day)},{collectedAt:'soon'},{sampleLabel:'x'.repeat(31)},{notes:'x'.repeat(501)},{verify:'yes'},{total:1}])
   expect((await call('post','lab-reports',body(bad))).status,JSON.stringify(bad).slice(0,60)).toBe(400);
  await call('post',`patients/${patientId}/archive`,{});
  expect((await call('post','lab-reports',body())).status).toBe(400);
  expect((await call('get','orders')).body).toEqual([]);
  const ok=iso(-day);await call('post',`patients/${patientId}/restore`,{});
  expect((await call('post','lab-reports',body({collectedAt:ok}))).body.history.find((h:any)=>h.status==='Collected').at).toBe(ok);
 });
});
