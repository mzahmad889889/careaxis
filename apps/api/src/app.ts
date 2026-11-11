import express from 'express';
import { randomBytes,randomUUID,scryptSync,timingSafeEqual } from 'node:crypto';
import { MemoryStore,type Store } from './store.js';
import { registerResults } from './results.js';
export const catalog=[
 {id:'cbc',name:'Complete Blood Count',department:'Hematology',sample:'EDTA blood',price:800,tat:'6 hours'},
 {id:'glucose',name:'Fasting Blood Glucose',department:'Biochemistry',sample:'Fluoride blood',price:350,tat:'4 hours'},
 {id:'lft',name:'Liver Function Panel',department:'Biochemistry',sample:'Serum',price:1500,tat:'12 hours'},
 {id:'thyroid',name:'Thyroid Profile',department:'Immunology',sample:'Serum',price:2400,tat:'24 hours'}
];
type Config={email:string;password:string;tenant:string;demo?:boolean};
export function createApp(store:Store=new MemoryStore(),config:Config={email:'',password:randomBytes(32).toString('hex'),tenant:'unconfigured'}){
 const app=express(),sessions=new Map<string,number>(),attempts=new Map<string,{count:number;until:number}>();
 const salt=randomBytes(16),hash=scryptSync(config.password,salt,64);
 app.disable('x-powered-by');app.use(express.json({limit:'32kb'}));
 app.use((_req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Cache-Control','no-store');next();});
 app.get('/health',(_req,res)=>{res.json({status:'ok'});});
 app.get('/api/config',(_req,res)=>{res.json({demo:!!config.demo});});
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
 app.get('/api/catalog',(_req,res)=>{res.json(catalog);});
 app.get('/api/patients',async(_req,res)=>{res.json((await store.list('patients',config.tenant)).map(({dedupe,...p})=>p));});
 app.post('/api/patients',async(req,res)=>{
  const {name,phone,age,sex}=req.body||{};
  if(typeof name!=='string'||name.trim().length<2||name.length>100||typeof phone!=='string'||!/^\+?[0-9]{10,15}$/.test(phone)||!Number.isInteger(age)||age<0||age>120||!['Female','Male','Other'].includes(sex)){res.status(400).json({error:'Enter a name, valid phone, age 0–120 and sex.'});return;}
  const id=randomUUID();const {dedupe,...patient}=await store.add('patients',config.tenant,{id,mrn:'CA-'+id.slice(0,8).toUpperCase(),name:name.trim(),phone,age,sex,createdAt:new Date().toISOString(),dedupe:name.trim().toLowerCase()+':'+phone});res.status(201).json(patient);
 });
 app.get('/api/orders',async(_req,res)=>{res.json(await store.list('orders',config.tenant));});
 app.post('/api/orders',async(req,res)=>{
  const {patientId,testIds}=req.body||{},patient=(await store.list('patients',config.tenant)).find(p=>p.id===patientId);
  if(!patient||!Array.isArray(testIds)||!testIds.length||testIds.length>20||new Set(testIds).size!==testIds.length||testIds.some(id=>!catalog.some(t=>t.id===id))){res.status(400).json({error:'Select an existing patient and valid, distinct tests.'});return;}
  const tests=catalog.filter(t=>testIds.includes(t.id)),id=randomUUID();res.status(201).json(await store.add('orders',config.tenant,{id,number:'LAB-'+id.slice(0,8).toUpperCase(),patientId,patientName:patient.name,tests,total:tests.reduce((s,t)=>s+t.price,0),status:'Ordered',createdAt:new Date().toISOString(),history:[{status:'Ordered',at:new Date().toISOString()}]}));
 });
 app.patch('/api/orders/:id',async(req,res)=>{
  const order=(await store.list('orders',config.tenant)).find(o=>o.id===req.params.id);if(!order){res.status(404).json({error:'Order not found.'});return;}
  const next:Record<string,string>={Ordered:'Collected',Collected:'Processing'};if(next[order.status]!==req.body?.status){res.status(order.status===req.body?.status?409:400).json({error:'Invalid transition. Refresh the order to see its current stage.'});return;}
  const updated=await store.update('orders',config.tenant,order.id,{status:req.body.status,history:[...order.history,{status:req.body.status,at:new Date().toISOString(),actor:config.email}]},order.status);
  if(!updated){res.status(409).json({error:'This order changed. Refresh before continuing.'});return;}res.json(updated);
 });
 registerResults(app,store,config.tenant,config.email);
 app.use((error:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(error.status||500).json({error:error.status?error.message:'An unexpected error occurred.'});});return app;
}
