import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people and values used only for tests.
const PW='Testing-password-123';
let store:MemoryStore,app:any,cookie:any;
const call=(method:'get'|'post'|'put'|'patch',path:string,body?:object,c=cookie)=>{const r=(request(app) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};

beforeEach(async()=>{
 store=new MemoryStore();
 app=createApp(store,{email:'admin@lab.test',password:PW,tenant:'lab',builtInStarter:true});
 cookie=(await request(app).post('/api/login').send({email:'admin@lab.test',password:PW})).headers['set-cookie'];
});

describe('report templates',()=>{
 it('loads the starter templates once, adds the missing template tests, and keeps a laboratory\'s own template',async()=>{
  const catalog=(await call('get','catalog')).body;
  const cbc=catalog.find((x:any)=>x.id==='cbc');
  expect(cbc.template.title).toBe('Complete Blood Count (CBC)');
  expect(cbc.template.sections.map((s:any)=>s.name)).toContain('ABSOLUTE WBC COUNT');
  expect(catalog.find((x:any)=>x.id==='hdl').template.sections[0].rows[0]).toEqual({parameter:'HDL',reference:'M: > 40 | F: > 50',unit:'mg/dL'});
  for(const id of ['malaria-ict','bilirubin-indirect','ldl'])expect(catalog.find((x:any)=>x.id===id)).toMatchObject({price:null,active:true});
  expect(catalog.filter((x:any)=>x.template).length).toBe(29);
  // The laboratory edits a template; a later visit never replaces it.
  const own={title:'Urea (own)',sections:[{name:'RENAL',rows:[{parameter:'Urea',reference:'10 - 50',unit:'mg/dL'}]}]};
  expect((await call('patch','catalog/urea',{template:own})).body.template).toEqual(own);
  expect((await call('get','catalog')).body.find((x:any)=>x.id==='urea').template).toEqual(own);
 });

 it('validates templates and lets a template be removed',async()=>{
  expect((await call('patch','catalog/urea',{template:{title:'X',sections:[]}})).status).toBe(400);
  expect((await call('patch','catalog/urea',{template:{title:'Urea',sections:[{name:'',rows:[{parameter:'A'},{parameter:'a'}]}]}})).status).toBe(400);
  // Sections with the same name merge, so a parameter repeated across them is caught.
  const split={title:'Urea',sections:[{name:'A',rows:[{parameter:'Urea'}]},{name:'B',rows:[{parameter:'Note'}]},{name:'a',rows:[{parameter:'Creatinine'}]}]};
  expect((await call('patch','catalog/urea',{template:split})).body.template.sections.map((s:any)=>[s.name,s.rows.length])).toEqual([['A',2],['B',1]]);
  expect((await call('patch','catalog/urea',{template:{title:'Urea',sections:[{name:'A',rows:[{parameter:'Urea'}]},{name:'B',rows:[{parameter:'X'}]},{name:'A',rows:[{parameter:'urea'}]}]}})).status).toBe(400);
  expect((await call('patch','catalog/urea',{template:null})).body.template).toBeNull();
 });

 it('copies the template into new orders and accepts results with sections and printed reference values',async()=>{
  await call('patch','catalog/cbc',{price:800});
  const p=(await call('post','patients',{name:'Example Patient',sex:'Male',ageYears:30})).body;
  const order=(await call('post','orders',{patientId:p.id,testIds:['cbc']})).body;
  expect(order.tests[0].template.title).toBe('Complete Blood Count (CBC)');
  // A later template change does not alter the order.
  await call('patch','catalog/cbc',{template:{title:'Changed',sections:[{name:'',rows:[{parameter:'Hb'}]}]}});
  expect((await call('get','orders')).body[0].tests[0].template.title).toBe('Complete Blood Count (CBC)');
  const samples=(await call('get',`orders/${order.id}/samples`)).body;
  for(const s of samples)await call('post',`samples/${s.id}/collect`,{});
  await call('patch',`orders/${order.id}`,{status:'Processing'});
  const results=[
   {testId:'cbc',section:'DIFFERENTIAL WBC COUNT',parameter:'Neutrophils',type:'numeric',value:55,unit:'%',reference:'40 - 70',low:40,high:70},
   {testId:'cbc',section:'ABSOLUTE WBC COUNT',parameter:'Neutrophils',type:'numeric',value:8.1,unit:'10³/µL',reference:'2.0 - 7.0',low:2,high:7},
  ];
  const saved=await call('put',`orders/${order.id}/results`,{results});
  expect(saved.status).toBe(200);
  expect(saved.body.results.map((r:any)=>[r.section,r.reference,r.flag])).toEqual([['DIFFERENTIAL WBC COUNT','40 - 70','Within range'],['ABSOLUTE WBC COUNT','2.0 - 7.0','High']]);
 });
});

describe('report header settings',()=>{
 it('starts from defaults, is saved by administrators and read by the laboratory',async()=>{
  expect((await call('get','report-settings')).body).toMatchObject({address:'',saved:false,signatures:[{title:'Medical Lab Technician',lines:''},{title:'',lines:''}]});
  const value={heading:'Example LABORATORY',address:'Example Road, Example City',phone:'03000000000',email:'lab@example.test',collectedAt:'Example Laboratory',signatures:[{title:'Medical Lab Technician',lines:'DMLT'},{title:'Dr Example',lines:'MBBS\nPathologist'}]};
  expect((await call('put','report-settings',value)).body).toEqual(value);
  expect((await call('put','report-settings',{...value,extra:1})).status).toBe(400);
  expect((await call('put','report-settings',{...value,email:'not-an-email'})).status).toBe(400);
  expect((await call('put','report-settings',{...value,email:''})).status).toBe(200);
  expect((await call('put','report-settings',value)).status).toBe(200);
  await call('post','users',{name:'Example Lab',email:'lab.user@lab.test',role:'lab',password:PW});
  const lab=(await request(app).post('/api/login').send({email:'lab.user@lab.test',password:PW})).headers['set-cookie'];
  expect((await call('get','report-settings',undefined,lab)).body).toEqual(value);
  expect((await call('put','report-settings',value,lab)).status).toBe(403);
 });
});
