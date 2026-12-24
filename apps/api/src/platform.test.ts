import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';
import {totp} from './superadmin.js';

let app:ReturnType<typeof createApp>,raw:MemoryStore,owner:ReturnType<typeof as>,sa:ReturnType<typeof as>;
const OWNER={email:'owner@example.test',password:'Owner-password-123'};
const PW='Clinic-password-123';
// A 1×1 PNG, and a file that claims to be PNG but is not.
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const FAKE_PNG='data:image/png;base64,'+Buffer.from('<svg onload="x()"></svg>').toString('base64');
const SVG='data:image/svg+xml;base64,'+Buffer.from('<svg/>').toString('base64');
const cookieOf=(res:any)=>res.headers['set-cookie'];
const as=(cookie:any)=>({
 get:(p:string)=>request(app).get('/api/'+p).set('Cookie',cookie),
 post:(p:string,b:object={})=>request(app).post('/api/'+p).set('Cookie',cookie).send(b),
 put:(p:string,b:object={})=>request(app).put('/api/'+p).set('Cookie',cookie).send(b),
 patch:(p:string,b:object={})=>request(app).patch('/api/'+p).set('Cookie',cookie).send(b),
 del:(p:string)=>request(app).delete('/api/'+p).set('Cookie',cookie),
});
// Signs in to the super admin console: password, then (first time) set up the authenticator with its code.
async function superAdmin(){
 const step1=await request(app).post('/api/superadmin/login').send(OWNER);
 expect(step1.status).toBe(200);
 const secret=step1.body.secret||raw.list('superadmin','_platform').then(r=>r[0].secret);
 const step2=await request(app).post('/api/superadmin/verify').send({token:step1.body.token,code:totp(await secret)});
 expect(step2.status).toBe(200);
 const c=cookieOf(step2);
 return {get:(p:string)=>request(app).get('/api/superadmin/'+p).set('Cookie',c),post:(p:string,b:object={})=>request(app).post('/api/superadmin/'+p).set('Cookie',c).send(b),
  put:(p:string,b:object={})=>request(app).put('/api/superadmin/'+p).set('Cookie',c).send(b),patch:(p:string,b:object={})=>request(app).patch('/api/superadmin/'+p).set('Cookie',c).send(b),del:(p:string)=>request(app).delete('/api/superadmin/'+p).set('Cookie',c)};
}
const login=(email:string,password=PW)=>request(app).post('/api/login').send({email,password});
const signupBody=(n:number,extra:object={})=>({organizationName:`Example Clinic ${n}`,ownerName:`Example Owner ${n}`,email:`clinic${n}@example.test`,phone:'03001234567',password:PW,...extra});
async function signup(n:number,extra:object={}){
 const res=await request(app).post('/api/signup').send(signupBody(n,extra));
 expect(res.status).toBe(201);
 return as(cookieOf(res));
}
const PLAN_SETTINGS={trialDays:14,signupOpen:true,paymentInstructions:'Example instructions set by the owner.',plans:[{id:'basic',name:'Basic',price:1000,description:''}]};

beforeEach(async()=>{
 raw=new MemoryStore();
 app=createApp(raw,{...OWNER,tenant:'main'});
 owner=as(cookieOf(await login(OWNER.email,OWNER.password)));
 sa=await superAdmin() as any;
});

describe('sign-up and separate workspaces',()=>{
 it('creates a workspace with its owner signed in on a free trial',async()=>{
  const clinic=await signup(1,{logo:PNG,city:'Example City'});
  const me=(await clinic.get('me')).body;
  expect(me).toMatchObject({name:'Example Owner 1',role:'admin',accountOwner:true,organization:{name:'Example Clinic 1',hasLogo:true,status:'trial',daysLeft:14}});
  const logo=await clinic.get('organization/logo');
  expect(logo.status).toBe(200);expect(logo.headers['content-type']).toBe('image/png');
  expect((await owner.get('organization/logo')).status).toBe(404);
  expect((await login('clinic1@example.test')).status).toBe(200);
 });

 it('lets an administrator change and remove the logo of their own workspace',async()=>{
  const JPG='data:image/jpeg;base64,'+Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3]).toString('base64');
  const a=await signup(1,{logo:PNG}),b=await signup(2),org=async(c:any)=>(await c.get('me')).body.organization;
  const before=await org(a);expect(before.logoVersion).toBeTruthy();
  const put=await a.put('organization/logo',{logo:JPG});expect(put.status).toBe(200);
  expect(await org(a)).toMatchObject({hasLogo:true,logoVersion:put.body.logoVersion});expect(put.body.logoVersion).not.toBe(before.logoVersion);
  expect((await a.get('organization/logo')).headers['content-type']).toBe('image/jpeg');
  // Nobody else's workspace changed; a clinic and the main workspace without a logo can add one.
  for(const c of [b,owner]){expect(await org(c)).toMatchObject({hasLogo:false,logoVersion:null});expect((await c.get('organization/logo')).status).toBe(404);}
  for(const c of [b,owner]){expect((await c.put('organization/logo',{logo:PNG})).status).toBe(200);expect((await org(c)).hasLogo).toBe(true);expect((await c.get('organization/logo')).headers['content-type']).toBe('image/png');}
  // The largest allowed file fits; anything else is refused and the saved logo stays.
  const big=(n:number)=>'data:image/jpeg;base64,'+Buffer.concat([Buffer.from([0xff,0xd8,0xff]),Buffer.alloc(n-3)]).toString('base64');
  expect((await a.put('organization/logo',{logo:big(300_000)})).status).toBe(200);
  for(const bad of [{},{logo:''},{logo:FAKE_PNG},{logo:SVG},{logo:big(300_001)},{logo:PNG,tenant:'main'}])expect((await a.put('organization/logo',bad)).status).toBe(400);
  expect((await a.get('organization/logo')).body.length).toBe(300_000);
  // Staff see it but cannot change it; signed out nothing is possible.
  await a.post('users',{name:'Example Lab A',email:'lab.a@example.test',role:'lab',password:PW});const lab=as(cookieOf(await login('lab.a@example.test')));
  expect((await lab.get('organization/logo')).status).toBe(200);expect((await lab.put('organization/logo',{logo:PNG})).status).toBe(403);expect((await lab.del('organization/logo')).status).toBe(403);
  expect((await request(app).put('/api/organization/logo').send({logo:PNG})).status).toBe(401);
  for(const c of [a,owner]){expect((await c.del('organization/logo')).status).toBe(200);expect(await org(c)).toMatchObject({hasLogo:false,logoVersion:null});expect((await c.get('organization/logo')).status).toBe(404);expect((await c.del('organization/logo')).status).toBe(200);}
  expect((await org(b)).hasLogo).toBe(true);
  // Read-only once the trial is over.
  await raw.update('organizations','_platform',(await raw.list('organizations','_platform')).find(o=>o.email==='clinic2@example.test')!.id,{trialEndsAt:new Date(0).toISOString()});
  expect((await b.put('organization/logo',{logo:PNG})).status).toBe(402);expect((await b.del('organization/logo')).status).toBe(402);
 });

 it('keeps each workspace’s records apart',async()=>{
  await owner.post('patients',{name:'Example Main Patient',sex:'Female',ageYears:30});
  const a=await signup(1),b=await signup(2);
  await a.post('patients',{name:'Example Clinic A Patient',sex:'Male',ageYears:20});
  expect((await a.get('patients')).body.map((p:any)=>p.name)).toEqual(['Example Clinic A Patient']);
  expect((await b.get('patients')).body).toEqual([]);
  expect((await owner.get('patients')).body.map((p:any)=>p.name)).toEqual(['Example Main Patient']);
  const aPatient=(await a.get('patients')).body[0];
  expect((await b.get(`patients/${aPatient.id}/record`)).status).toBe(404);
  expect((await b.patch('patients/'+aPatient.id,{doctorId:null})).status).toBe(404);
  // Staff added in one workspace sign in to that workspace only.
  expect((await a.post('users',{name:'Example Lab A',email:'lab.a@example.test',role:'lab',password:PW})).status).toBe(201);
  const lab=as(cookieOf(await login('lab.a@example.test')));
  expect((await lab.get('patients')).body.map((p:any)=>p.name)).toEqual(['Example Clinic A Patient']);
  expect((await b.get('users')).body).toEqual([expect.objectContaining({email:'clinic2@example.test'})]);
 });

 it('keeps sign-in emails unique across workspaces',async()=>{
  const a=await signup(1);
  expect((await request(app).post('/api/signup').send(signupBody(2,{email:'clinic1@example.test'}))).status).toBe(409);
  expect((await request(app).post('/api/signup').send(signupBody(3,{email:OWNER.email}))).status).toBe(409);
  expect((await owner.post('users',{name:'Example Copy',email:'clinic1@example.test',role:'lab',password:PW})).status).toBe(409);
  await owner.post('users',{name:'Example Main Lab',email:'main.lab@example.test',role:'lab',password:PW});
  expect((await a.post('users',{name:'Example Copy',email:'main.lab@example.test',role:'lab',password:PW})).status).toBe(409);
 });

 it('refuses an email used by an older account in the main workspace, so its sign-in is not taken over',async()=>{
  await raw.add('users','main',{id:'legacy-user',name:'Example Legacy',email:'legacy@example.test',role:'lab',active:true,passwordHash:'x'});
  expect((await request(app).post('/api/signup').send(signupBody(5,{email:'legacy@example.test'}))).status).toBe(409);
  const b=await signup(6);
  expect((await b.post('users',{name:'Example Copy',email:'legacy@example.test',role:'lab',password:PW})).status).toBe(409);
 });

 it('validates sign-up details and the logo',async()=>{
  for(const bad of [{organizationName:'A'},{email:'nope'},{phone:'123'},{password:'short'},{logo:FAKE_PNG},{logo:SVG},{extra:1},{payment:{planId:'missing',method:'Cash',amount:1,reference:'ABCD'}}])
   expect((await request(app).post('/api/signup').send(signupBody(9,bad))).status).toBe(400);
  await sa.put('settings',{...PLAN_SETTINGS,signupOpen:false});
  expect((await request(app).post('/api/signup').send(signupBody(9))).status).toBe(403);
 });

 it('protects the workspace’s account owner and lets users edit their own profile',async()=>{
  const a=await signup(1);
  const me=(await a.get('users')).body[0];
  expect((await a.patch('users/'+me.id,{active:false})).status).toBe(400);
  expect((await a.patch('users/'+me.id,{role:'lab'})).status).toBe(400);
  expect((await a.patch('me',{name:'Example Renamed',phone:'03111234567'})).body).toEqual({name:'Example Renamed',phone:'03111234567'});
  expect((await a.get('me')).body).toMatchObject({name:'Example Renamed',phone:'03111234567'});
  expect((await a.patch('me',{role:'admin'})).status).toBe(400);
  expect((await owner.patch('me',{name:'Example'})).status).toBe(400);
 });
});

describe('subscriptions',()=>{
 it('lets only the platform owner manage plans and approve payments',async()=>{
  const a=await signup(1);
  expect((await a.get('superadmin/settings')).status).toBe(401);
  expect((await owner.get('superadmin/clinics')).status).toBe(401);
  expect((await owner.get('platform/settings')).status).toBe(404);
  for(const bad of [{...PLAN_SETTINGS,trialDays:0},{...PLAN_SETTINGS,plans:[{name:'X',price:0}]},{...PLAN_SETTINGS,extra:1}])
   expect((await sa.put('settings',bad)).status).toBe(400);
  expect((await sa.put('settings',PLAN_SETTINGS)).status).toBe(200);
  expect((await request(app).get('/api/signup/options')).body).toMatchObject({open:true,trialDays:14,plans:[{id:'basic',name:'Basic',price:1000}],paymentMethods:['Bank transfer','JazzCash','EasyPaisa']});
  const b=await signup(2,{payment:{planId:'basic',method:'JazzCash',amount:1000,reference:'TXN-0001'}});
  expect((await b.get('organization')).body).toMatchObject({status:'pending',payments:[expect.objectContaining({reference:'TXN-0001',status:'pending'})]});
  const org=(await sa.get('clinics')).body.find((o:any)=>o.name==='Example Clinic 2');
  const pay=org.payments[0];
  expect((await a.post(`superadmin/clinics/${org.id}/payments/${pay.id}/approve`,{months:1})).status).toBe(401);
  expect((await sa.post(`clinics/${org.id}/payments/${pay.id}/approve`,{months:0})).status).toBe(400);
  const approved=await sa.post(`clinics/${org.id}/payments/${pay.id}/approve`,{months:1});
  expect(approved.body).toMatchObject({status:'active',planName:'Basic'});
  expect((await sa.post(`clinics/${org.id}/payments/${pay.id}/approve`,{months:1})).status).toBe(409);
 });

 it('opens branches when Premium is bought: after approval, for a new or an existing clinic',async()=>{
  const c=await signup(1,{plan:{planId:'pro'}}),org=(await raw.list('organizations','_platform'))[0],add=(name:string)=>c.post('branches',{name});
  expect((await add('Second')).status).toBe(403);
  expect((await c.post('subscription/payment',{planId:'premium',method:'Bank transfer',amount:15000,reference:'EXAMPLE-1'})).status).toBe(201);
  // Sending a payment is not enough: the platform owner approves it first.
  expect((await add('Second')).status).toBe(403);expect((await c.get('me')).body.canAddBranches).toBe(false);
  const pay=(await raw.list('organizations','_platform'))[0].payments[0];
  expect((await sa.post(`clinics/${org.id}/payments/${pay.id}/approve`,{months:1})).status).toBe(200);
  expect((await c.get('me')).body).toMatchObject({canAddBranches:true,organization:{plan:{id:'premium'}}});
  expect((await add('Second')).status).toBe(201);
  // The owner of the platform can also change the plan by hand.
  await sa.post(`clinics/${org.id}/plan`,{planId:'pro'});expect((await add('Third')).status).toBe(403);expect((await c.get('branches')).body).toHaveLength(2);
  await sa.post(`clinics/${org.id}/plan`,{planId:'premium'});expect((await add('Third')).status).toBe(201);
 });

 it('offers Basic, Pro, Premium and a custom plan until the owner changes them',async()=>{
  const o=(await request(app).get('/api/signup/options')).body;
  expect(o.plans.map((p:any)=>[p.name,p.price,p.modules.length,p.branches])).toEqual([['Basic',3000,2,false],['Pro',5000,5,false],['Premium',15000,5,true]]);
  expect(o.setupFee).toBe(20000);
  const priceOf=async(n:number,modules:string[])=>(await (await signup(n,{plan:{planId:'custom',modules}})).get('organization')).body.plan;
  expect(await priceOf(1,['pharmacy'])).toEqual({id:'custom',name:'Custom',price:1500,modules:['pharmacy'],branches:false});
  expect((await priceOf(2,['dental','pharmacy','clinic'])).price).toBe(4500);
  // Never more than the plan that has the same modules.
  expect((await priceOf(3,['clinic','lab','pharmacy','dental'])).price).toBe(5000);
 });
 it('refuses unknown plans, modules and prices sent by the browser',async()=>{
  for(const plan of [{planId:'gold'},{planId:'custom'},{planId:'custom',modules:[]},{planId:'custom',modules:['clinic','clinic']},{planId:'custom',modules:['x']},{planId:'custom',modules:'clinic'},null])
   expect((await request(app).post('/api/signup').send(signupBody(9,{plan}))).status).toBe(400);
  const a=await signup(1,{plan:{planId:'custom',modules:['dental'],planPrice:1,price:1}});
  expect((await a.get('organization')).body.plan.price).toBe(1500);
  for(const bad of [{setupFee:-1},{setupFee:1.5},{modulePrices:{clinic:1}},{modulePrices:{clinic:0,lab:1,pharmacy:1,dental:1,accounting:1}},{modulePrices:{x:1}},{plans:[{id:'custom',name:'Taken',price:5}]},{plans:[{name:'Empty',price:5,modules:[]}]}])
   expect((await sa.put('settings',{...PLAN_SETTINGS,...bad})).status).toBe(400);
 });
 it('puts workspaces from before plans on Pro, and lets only the super admin change a plan',async()=>{
  const a=await signup(1);
  expect((await a.get('me')).body.organization).toMatchObject({setupDue:true,plan:{id:'pro',price:5000}});
  expect((await owner.get('me')).body.organization.plan).toMatchObject({id:'pro'});
  const list=(await sa.get('clinics')).body;expect(list.map((o:any)=>o.plan.id)).toEqual(['pro','pro']);
  const id=list[1].id,before=(await a.get('organization')).body;
  expect((await a.post(`superadmin/clinics/${id}/plan`,{planId:'premium'})).status).toBe(401);
  expect((await sa.post(`clinics/${id}/plan`,{planId:'nope'})).status).toBe(400);
  expect((await sa.post(`clinics/${id}/plan`,{planId:'basic'})).body.plan).toMatchObject({id:'basic',price:3000});
  const after=(await a.get('organization')).body;expect(after).toEqual({...before,plan:after.plan});
  // A plan never closes a screen: pharmacy and accounting still work on Basic.
  for(const p of ['medicines','accounting/summary?from=2026-01-01&to=2026-01-31','dental/treatments'])expect((await a.get(p)).status).toBe(200);
  // An approved payment sets its plan, and the installation fee is no longer due.
  await a.post('subscription/payment',{planId:'custom',modules:['clinic','dental'],method:'JazzCash',amount:23000,reference:'TXN-9001'});
  const pay=(await sa.get('clinics')).body[1].payments[0];await sa.post(`clinics/${id}/payments/${pay.id}/approve`,{months:1});
  expect((await a.get('organization')).body).toMatchObject({status:'active',setupDue:false,plan:{id:'custom',price:3000,modules:['clinic','dental']}});
 });
 it('limits a workspace whose trial ended until a payment is submitted, and after a rejection',async()=>{
  await sa.put('settings',PLAN_SETTINGS);
  const a=await signup(1);
  const org=(await raw.list('organizations','_platform'))[0];
  await raw.update('organizations','_platform',org.id,{trialEndsAt:new Date(Date.now()-1000).toISOString()});
  // Expired: records stay readable, every change is refused until a payment is sent.
  expect((await a.get('patients')).status).toBe(200);
  expect((await a.post('patients',{name:'Example Patient',sex:'Female',ageYears:34})).status).toBe(402);
  expect((await a.get('me')).body.organization).toMatchObject({status:'expired',blocked:true});
  const sent=await a.post('subscription/payment',{planId:'basic',method:'Bank transfer',amount:1000,reference:'BANK-77'});
  expect(sent.status).toBe(201);
  expect((await a.post('subscription/payment',{planId:'basic',method:'Bank transfer',amount:1000,reference:'BANK-78'})).status).toBe(409);
  expect((await a.get('patients')).status).toBe(200);
  const pay=(await sa.get('clinics')).body[1].payments[0];
  expect((await sa.post(`clinics/${org.id}/payments/${pay.id}/reject`,{note:'Not received'})).body).toMatchObject({status:'expired'});
  expect((await a.post('patients',{name:'Example Patient',sex:'Female',ageYears:34})).status).toBe(402);
 });
});

describe('starter medicine list',()=>{
 it('copies the owner’s medicines (no quantities) to new and, on request, existing workspaces',async()=>{
  const early=await signup(1);
  await owner.post('medicines',{name:'Demo Starter A',form:'Tablet',price:100,discount:3,stock:40,reorderLevel:5,barcode:'8960000000001'});
  await owner.post('medicines',{name:'Demo Starter B',form:'Syrup',price:50,stock:7});
  expect((await early.post('superadmin/starter/from-main-stock')).status).toBe(401);
  expect((await sa.post('starter/from-main-stock')).body).toMatchObject({source:'custom',count:2});
  const fresh=await signup(2);
  const meds=(await fresh.get('medicines')).body;
  expect(meds.map((m:any)=>[m.name,m.price,m.discount,m.stock,m.barcode])).toEqual([['Demo Starter A',100,3,0,'8960000000001'],['Demo Starter B',50,0,0,'']]);
  // An existing workspace sees what is missing and loads it once; its own medicines are kept.
  await early.post('medicines',{name:'Demo Starter A',form:'Tablet',price:120,stock:2});
  expect((await early.get('medicines/starter')).body).toEqual({total:2,missing:1});
  expect((await early.post('medicines/starter/load')).body).toEqual({added:1,skipped:1});
  expect((await early.get('medicines/starter')).body.missing).toBe(0);
  expect((await early.get('medicines')).body.find((m:any)=>m.name==='Demo Starter A')).toMatchObject({price:120,stock:2});
  expect((await owner.get('medicines')).body.find((m:any)=>m.name==='Demo Starter A').stock).toBe(40);
  expect((await sa.del('starter')).body.source).toBe('built-in');
  const later=await signup(3);
  expect((await later.get('medicines')).body).toEqual([]);
 });
});

describe('built-in starter list',()=>{
 it('fills new and empty pharmacies automatically, once, with stock 0',async()=>{
  app=createApp(raw=new MemoryStore(),{...OWNER,tenant:'main',builtInStarter:true});
  owner=as(cookieOf(await login(OWNER.email,OWNER.password)));
  const fresh=await signup(1);
  const meds=(await fresh.get('medicines')).body;
  expect(meds.length).toBeGreaterThan(500);
  expect(meds.every((m:any)=>m.stock===0&&m.price>0)).toBe(true);
  // The main workspace was empty: the first visit loads the list, simultaneous visits only once.
  const [x,y]=await Promise.all([owner.get('medicines'),owner.get('medicines')]);
  expect(x.body.length).toBe(meds.length);expect(y.body.length).toBe(meds.length);
  expect((await owner.get('medicines')).body.length).toBe(meds.length);
 });
});

describe('super admin console',()=>{
 it('needs the password and a fresh authenticator code, and limits attempts',async()=>{
  expect((await request(app).get('/api/superadmin/me')).status).toBe(401);
  expect((await request(app).post('/api/superadmin/login').send({email:OWNER.email,password:'Wrong-password-1'})).status).toBe(401);
  const step1=await request(app).post('/api/superadmin/login').send(OWNER);
  expect(step1.body.next).toBe('code');
  const {secret,lastStep}=(await raw.list('superadmin','_platform'))[0];
  expect((await request(app).post('/api/superadmin/verify').send({token:step1.body.token,code:'000000'})).status).toBe(401);
  // The code already used (by the beforeEach sign-in) cannot be used again, also when a new 30-second step has begun.
  expect((await request(app).post('/api/superadmin/verify').send({token:step1.body.token,code:totp(secret,lastStep*30_000)})).status).toBe(401);
  // Clinic sessions never open the console, and the console cookie never opens clinic data.
  expect((await owner.get('superadmin/users')).status).toBe(401);
  for(let i=0;i<5;i++)await request(app).post('/api/superadmin/login').send({email:OWNER.email,password:'Wrong-password-1'});
  expect((await request(app).post('/api/superadmin/login').send(OWNER)).status).toBe(429);
 });

 it('lets only one authenticator set-up finish',async()=>{
  app=createApp(raw=new MemoryStore(),{...OWNER,tenant:'main'});
  const a=(await request(app).post('/api/superadmin/login').send(OWNER)).body,b=(await request(app).post('/api/superadmin/login').send(OWNER)).body;
  expect([a.next,b.next]).toEqual(['setup','setup']);
  expect((await request(app).post('/api/superadmin/verify').send({token:a.token,code:totp(a.secret)})).status).toBe(200);
  expect((await request(app).post('/api/superadmin/verify').send({token:b.token,code:totp(b.secret)})).status).toBe(401);
  expect((await raw.list('superadmin','_platform'))[0].secret).toBe(a.secret);
 });

 it('lists every clinic and user, disables users and resets passwords',async()=>{
  const a=await signup(1);
  await a.post('users',{name:'Example Lab A',email:'lab.a@example.test',role:'lab',password:PW});
  const lab=as(cookieOf(await login('lab.a@example.test')));
  const users=(await sa.get('users')).body;
  expect(users.map((u:any)=>[u.clinic,u.email]).sort()).toEqual([['Example Clinic 1','clinic1@example.test'],['Example Clinic 1','lab.a@example.test']]);
  expect(JSON.stringify(users)).not.toMatch(/passwordHash|scrypt/);
  const labUser=users.find((u:any)=>u.email==='lab.a@example.test');
  expect((await sa.patch(`users/${labUser.tenant}/${labUser.id}`,{active:false})).body.active).toBe(false);
  expect((await lab.get('patients')).status).toBe(401);
  expect((await login('lab.a@example.test')).status).toBe(401);
  await sa.patch(`users/${labUser.tenant}/${labUser.id}`,{active:true});
  expect((await sa.post(`users/${labUser.tenant}/${labUser.id}/password`,{password:'short'})).status).toBe(400);
  await sa.post(`users/${labUser.tenant}/${labUser.id}/password`,{password:'Another-password-7'});
  expect((await login('lab.a@example.test','Another-password-7')).status).toBe(200);
  expect((await sa.patch(`users/not-a-clinic/${labUser.id}`,{active:false})).status).toBe(404);
  const clinic=(await sa.get('clinics')).body.find((c:any)=>c.name==='Example Clinic 1');
  expect(clinic).toMatchObject({users:2,suspended:false});
  expect((await sa.get('overview')).body).toMatchObject({clinics:2,users:2,suspended:0});
 });

 it('sets a clinic active for 30 days, on trial for 14 days, or suspended as expired and read-only',async()=>{
  const a=await signup(1);
  const patient=(await a.post('patients',{name:'Example Patient',sex:'Female',ageYears:34})).body;
  const id=(await sa.get('clinics')).body.find((c:any)=>c.name==='Example Clinic 1').id;
  const days=(iso:string)=>Math.round((Date.parse(iso)-Date.now())/86_400_000);
  // Active: paid for 30 days from today.
  const active=(await sa.post(`clinics/${id}/status`,{status:'active'})).body;
  expect(active).toMatchObject({status:'active',blocked:false});expect(days(active.paidUntil)).toBe(30);
  // Free trial: 14 days from today, and the paid period is cleared.
  // A later date already paid for is never shortened.
  const far=new Date(Date.now()+90*86_400_000).toISOString();
  await raw.update('organizations','_platform',id,{paidUntil:far});
  expect((await sa.post(`clinics/${id}/status`,{status:'active'})).body.paidUntil).toBe(far);
  const trial=(await sa.post(`clinics/${id}/status`,{status:'trial'})).body;
  expect(trial).toMatchObject({status:'trial',paidUntil:null,blocked:false});expect(days(trial.trialEndsAt)).toBe(14);
  // Suspended: still signs in and reads its records, but every change is refused with a pay-dues message.
  expect((await sa.post(`clinics/${id}/status`,{status:'suspended',reason:'Dues for November'})).body).toMatchObject({status:'suspended',blocked:true,suspendReason:'Dues for November'});
  expect((await login('clinic1@example.test')).status).toBe(200);
  expect((await a.get('me')).body.organization).toMatchObject({status:'suspended',blocked:true,suspendReason:'Dues for November'});
  expect((await a.get('patients')).body.map((p:any)=>p.id)).toEqual([patient.id]);
  const write=await a.post('patients',{name:'Another Patient',sex:'Male',ageYears:40});
  expect(write.status).toBe(402);expect(write.body.error).toMatch(/suspended.*pay your dues/i);
  expect((await sa.get('overview')).body).toMatchObject({suspended:1});
  // Paying the dues: the clinic sends a payment; approving it lifts the suspension.
  await sa.put('settings',PLAN_SETTINGS);
  expect((await a.post('subscription/payment',{planId:'basic',method:'JazzCash',amount:1000,reference:'TX-EXAMPLE-1'})).status).toBe(201);
  expect((await a.get('me')).body.organization.status).toBe('suspended');
  const pay=(await sa.get('clinics')).body.find((c:any)=>c.id===id).payments[0];
  expect((await sa.post(`clinics/${id}/payments/${pay.id}/approve`,{months:1})).body).toMatchObject({status:'active',suspended:false});
  expect((await a.post('patients',{name:'Another Patient',sex:'Male',ageYears:40})).status).toBe(201);
  // Custom length and validation.
  expect(days((await sa.post(`clinics/${id}/status`,{status:'trial',days:7})).body.trialEndsAt)).toBe(7);
  expect((await sa.post(`clinics/${id}/status`,{status:'active',days:0})).status).toBe(400);
  expect((await sa.post(`clinics/${id}/status`,{status:'paused'})).status).toBe(400);
  expect((await sa.post('clinics/not-a-clinic/status',{status:'active'})).status).toBe(404);
 });
});
