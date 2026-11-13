import express from 'express';
import { randomBytes,randomUUID,scryptSync,timingSafeEqual } from 'node:crypto';
import { MemoryStore,type Store } from './store.js';
import { registerResults } from './results.js';
import { registerCatalog,orderableTests } from './catalog.js';
import { registerSamples,createSamples,allSamplesCollected } from './samples.js';
import { registerDoctors,resolveDoctorId } from './doctors.js';
import { parsePatient } from './patients.js';
const fail409=(message:string):never=>{throw Object.assign(new Error(message),{status:409});};
import { registerPharmacy } from './pharmacy.js';
import { registerAccounting } from './accounting.js';
type Config={email:string;password:string;tenant:string;demo?:boolean;organizationName?:string;trustProxy?:number};
export function createApp(store:Store=new MemoryStore(),config:Config={email:'',password:randomBytes(32).toString('hex'),tenant:'unconfigured'}){
 const app=express(),sessions=new Map<string,number>(),attempts=new Map<string,{count:number;until:number}>();
 const organizationName=config.organizationName?.trim()||'CareAxis Laboratory';
 if(organizationName.length>100)throw new Error('Organization name must be up to 100 characters.');
 const salt=randomBytes(16),hash=scryptSync(config.password,salt,64);
 // Number of reverse proxies in front of the app (Coolify's proxy is one). With 1, the visitor address
 // is the one the proxy appends to X-Forwarded-For, so login throttling is per visitor and addresses a
 // visitor adds themselves are ignored. Left at 0 (default) the header is ignored entirely.
 const trustProxy=config.trustProxy??0;
 if(!Number.isInteger(trustProxy)||trustProxy<0||trustProxy>5)throw new Error('TRUST_PROXY must be a whole number of proxy hops from 0 to 5.');
 if(trustProxy)app.set('trust proxy',trustProxy);
 app.disable('x-powered-by');app.use(express.json({limit:'32kb'}));
 app.use((_req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Cache-Control','no-store');next();});
 app.get('/health',(_req,res)=>{res.json({status:'ok'});});
 app.get('/api/config',(_req,res)=>{res.json({demo:!!config.demo,organizationName});});
 const tokenOf=(req:express.Request)=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('careaxis='))?.slice(9)||'';
 app.post('/api/login',(req,res)=>{
  const now=Date.now(),ip=req.ip||'local';let bucket=attempts.get(ip);if(!bucket||bucket.until<now)bucket={count:0,until:now+900000};attempts.set(ip,bucket);
  if(bucket.count>=10){res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});return;}
  const {email,password}=req.body||{};
  if(typeof email!=='string'||typeof password!=='string'||password.length>256||email!==config.email||!timingSafeEqual(hash,scryptSync(password,salt,64))){bucket.count++;res.status(401).json({error:'Incorrect email or password.'});return;}
  for(const [token,expiry] of sessions)if(expiry<now)sessions.delete(token);
  const token=randomBytes(32).toString('hex');sessions.set(token,now+28800000);attempts.delete(ip);
  res.cookie('careaxis',token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',maxAge:28800000,path:'/'}).json({name:'Workspace Administrator'});
 });
 app.use('/api',(req,res,next)=>{if((sessions.get(tokenOf(req))||0)<Date.now()){res.status(401).json({error:'Please sign in.'});return;}if(!['GET','HEAD'].includes(req.method)&&req.headers['sec-fetch-site']==='cross-site'){res.status(403).json({error:'Cross-site request rejected.'});return;}next();});
 app.post('/api/logout',(req,res)=>{sessions.delete(tokenOf(req));res.clearCookie('careaxis',{path:'/'}).json({ok:true});});
 app.get('/api/me',(_req,res)=>{res.json({name:'Workspace Administrator'});});
 registerCatalog(app,store,config.tenant,config.email);
 registerSamples(app,store,config.tenant,config.email);
 registerDoctors(app,store,config.tenant,config.email);
 registerPharmacy(app,store,config.tenant,config.email);
 registerAccounting(app,store,config.tenant,config.email);
 app.get('/api/patients',async(_req,res)=>{res.json((await store.list('patients',config.tenant)).map(({dedupe,...p})=>p));});
 app.post('/api/patients',async(req,res)=>{
  const fields=parsePatient(req.body);
  const doctorId=await resolveDoctorId(store,config.tenant,fields.doctorId);
  // Duplicate checks: name + phone (also enforced by the store's unique key) and CNIC. Without either,
  // there is nothing reliable to compare; the web form warns about patients with the same name.
  await checkDuplicates(fields);
  const id=randomUUID();
  const {dedupe,...patient}=await store.add('patients',config.tenant,{id,mrn:'CA-'+id.slice(0,8).toUpperCase(),...fields,doctorId,createdAt:new Date().toISOString(),...(fields.phone?{dedupe:fields.name.toLowerCase()+':'+fields.phone}:{})});
  res.status(201).json(patient);
 });
 // Name + phone and CNIC must be unique among other patients (excludeId is the patient being edited).
 const checkDuplicates=async(fields:{name:string;phone:string;cnic:string},excludeId?:string)=>{
  const others=(await store.list('patients',config.tenant)).filter(p=>p.id!==excludeId);
  if(fields.phone&&others.some(p=>p.phone===fields.phone&&String(p.name).toLowerCase()===fields.name.toLowerCase()))fail409('A patient with this name and phone number is already registered.');
  if(fields.cnic&&others.some(p=>p.cnic===fields.cnic))fail409('A patient with this CNIC is already registered.');
 };
 // Edits every registration field except the MR number and registration date; each change is recorded.
 // Existing lab orders keep the patient name they were created with.
 app.put('/api/patients/:id',async(req,res)=>{
  const fields=parsePatient(req.body);
  const patient=(await store.list('patients',config.tenant)).find(p=>p.id===String(req.params.id));
  if(!patient){res.status(404).json({error:'Patient not found.'});return;}
  const doctorId=fields.doctorId===patient.doctorId?patient.doctorId:await resolveDoctorId(store,config.tenant,fields.doctorId);
  await checkDuplicates(fields,patient.id);
  const next:Record<string,unknown>={...fields,doctorId};
  const changes=Object.fromEntries(Object.entries(next).filter(([k,v])=>k!=='age'&&(patient[k]??(k==='dob'||k==='doctorId'?null:''))!==v).map(([k,v])=>[k,{from:patient[k]??null,to:v}]));
  if(!Object.keys(changes).length){const {dedupe,...same}=patient;res.json(same);return;}
  const at=new Date().toISOString();
  const {dedupe,...updated}=(await store.update('patients',config.tenant,patient.id,{...next,dedupe:fields.phone?fields.name.toLowerCase()+':'+fields.phone:null,updatedAt:at,updatedBy:config.email,history:[...(patient.history||[]),{at,actor:config.email,changes}]}))!;
  res.json(updated);
 });
 // Only the assigned doctor changes here (used by the quick "Assign doctor" action).
 app.patch('/api/patients/:id',async(req,res)=>{
  const body=req.body&&typeof req.body==='object'?req.body:{};
  if(Object.keys(body).length!==1||!('doctorId' in body)){res.status(400).json({error:'Only the assigned doctor can be changed.'});return;}
  const patient=(await store.list('patients',config.tenant)).find(p=>p.id===String(req.params.id));
  if(!patient){res.status(404).json({error:'Patient not found.'});return;}
  const doctorId=await resolveDoctorId(store,config.tenant,body.doctorId);
  const {dedupe,...updated}=(await store.update('patients',config.tenant,patient.id,{doctorId,doctorAssignedAt:new Date().toISOString()}))!;
  res.json(updated);
 });
 app.get('/api/orders',async(_req,res)=>{res.json(await store.list('orders',config.tenant));});
 app.post('/api/orders',async(req,res)=>{
  const {patientId,testIds}=req.body||{},patient=(await store.list('patients',config.tenant)).find(p=>p.id===patientId);
  if(!patient||!Array.isArray(testIds)||!testIds.length||testIds.length>20||new Set(testIds).size!==testIds.length||testIds.some(id=>typeof id!=='string')){res.status(400).json({error:'Select an existing patient and valid, distinct tests.'});return;}
  // Orders keep a snapshot of each test (name, sample, price…) taken from the current catalog.
  const resolved=await orderableTests(store,config.tenant,testIds);if(!resolved.tests){res.status(400).json({error:resolved.error});return;}
  const tests=resolved.tests,id=randomUUID(),at=new Date().toISOString();
  // Samples are created first: if this request fails part-way, unused samples point at an order that does not exist and cannot be collected.
  const sampleIds=await createSamples(store,config.tenant,id,tests,at);
  res.status(201).json(await store.add('orders',config.tenant,{id,number:'LAB-'+id.slice(0,8).toUpperCase(),patientId,patientName:patient.name,tests,total:tests.reduce((s,t)=>s+t.price,0),status:'Ordered',createdAt:at,sampleTracking:true,sampleIds,history:[{status:'Ordered',at,actor:config.email}]}));
 });
 app.patch('/api/orders/:id',async(req,res)=>{
  const order=(await store.list('orders',config.tenant)).find(o=>o.id===req.params.id);if(!order){res.status(404).json({error:'Order not found.'});return;}
  const next:Record<string,string>={Ordered:'Collected',Collected:'Processing'};if(next[order.status]!==req.body?.status){res.status(order.status===req.body?.status?409:400).json({error:'Invalid transition. Refresh the order to see its current stage.'});return;}
  // Sample-tracked orders reach Collected only through sample collection. Orders created before
  // sample tracking (no sampleTracking flag) keep the original manual step.
  if(order.sampleTracking&&order.status==='Ordered'&&!(await allSamplesCollected(store,config.tenant,order))){res.status(409).json({error:'Collect each sample first. The order moves to Collected when its last sample is collected.'});return;}
  const updated=await store.update('orders',config.tenant,order.id,{status:req.body.status,history:[...order.history,{status:req.body.status,at:new Date().toISOString(),actor:config.email}]},order.status);
  if(!updated){res.status(409).json({error:'This order changed. Refresh before continuing.'});return;}res.json(updated);
 });
 registerResults(app,store,config.tenant,config.email);
 app.use((error:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(error.status||500).json({error:error.status?error.message:'An unexpected error occurred.'});});return app;
}
