import express from 'express';
import { createHmac,randomBytes,randomUUID,scryptSync,timingSafeEqual } from 'node:crypto';
import { MemoryStore,type Store,type Data } from './store.js';
import { registerResults } from './results.js';
import { registerCatalog} from './catalog.js';
import { registerSamples,createSamples,allSamplesCollected } from './samples.js';
import { registerDoctors,resolveDoctorId } from './doctors.js';
import { parsePatient } from './patients.js';
import { registerPharmacy } from './pharmacy.js';
import { registerAccounting } from './accounting.js';
import { registerUsers,verifyPassword,hashPassword,validPassword,sessionUserOf } from './users.js';
import { createNotifier,registerNotifications } from './notifications.js';
import { registerClinical,pendingSuggestion,completeSuggestion } from './clinical.js';
import { CAPABILITIES,ROLE_LABELS,can,currentActor,currentUser,currentTenant,requiredCapability,runAs,currentBranch,type SessionUser } from './access.js';
import { PLATFORM,findAccount,emailInUse,registerSignup,registerOrganization,subscriptionState,setBuiltInStarter,planOf } from './platform.js';
import { registerSuperAdmin } from './superadmin.js';
import { registerLabPackages, orderSelection } from './lab-starter.js';
import { registerVisits, createVisit } from './visits.js';
import { registerCheckout } from './checkout.js';
import { registerDental } from './dental.js';
import { registerDashboard } from './dashboard.js';
import { registerDentalChart } from './dental-chart.js';
import { registerReportSettings } from './report-templates.js';
import { registerIdempotency } from './idempotency.js';
import { acrossBranches,branchList,branchStore,mayUse,registerBranches,requestBranch } from './branches.js';
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const fail409=(message:string):never=>fail(message,409);
type Config={email:string;password:string;tenant:string;demo?:boolean;organizationName?:string;trustProxy?:number;resetSuperAdmin2fa?:boolean;builtInStarter?:boolean};
const SESSION_MS=28_800_000;
// Requests an expired workspace can still make.
const SUBSCRIPTION_OPEN=new Set(['GET /api/me','PATCH /api/me','POST /api/me/password','POST /api/logout','GET /api/organization','GET /api/organization/logo','POST /api/subscription/payment']);
const DUMMY_HASH=hashPassword(randomBytes(16).toString('hex'));

/**
 * Every module stores records under `tenant`, the default workspace id. This wrapper replaces that id with
 * the signed-in user's workspace, so each clinic only ever reads and writes its own records. Called
 * outside a signed-in request it throws instead of falling back to any workspace. Platform records
 * (PLATFORM) pass through unchanged and are only used by platform code.
 */
function workspaceStore(raw:Store,defaultTenant:string):Store{
 const t=(tenant:string)=>tenant===defaultTenant?currentTenant():tenant;
 return {
  list:(kind,tenant)=>raw.list(kind,t(tenant)),
  add:(kind,tenant,data)=>raw.add(kind,t(tenant),data),
  update:(kind,tenant,id,changes,expectedStatus,expectedRev)=>raw.update(kind,t(tenant),id,changes,expectedStatus,expectedRev),
  remove:(kind,tenant,id)=>raw.remove(kind,t(tenant),id),
 };
}

export function createApp(raw:Store=new MemoryStore(),config:Config={email:'',password:randomBytes(32).toString('hex'),tenant:'unconfigured'}){
 const app=express(),sessions=new Map<string,{expiry:number;user:SessionUser}>(),attempts=new Map<string,{count:number;until:number}>();
 const tenant=config.tenant,store=branchStore(workspaceStore(raw,tenant));
 setBuiltInStarter(!!config.builtInStarter);
 const organizationName=config.organizationName?.trim()||'CareAxis Laboratory';
 if(organizationName.length>100)throw new Error('Organization name must be up to 100 characters.');
 const salt=randomBytes(16),hash=scryptSync(config.password,salt,64);
 // The owner account from server settings: always an administrator, not stored with other users.
 // The owner also runs the platform: sign-ups, plans and subscription payments of every workspace.
 const OWNER:SessionUser={id:'owner',name:'Administrator',email:config.email,role:'admin',doctorId:null,owner:true,tenant};
 // Number of reverse proxies in front of the app (Coolify's proxy is one). With 1, the visitor address
 // is the one the proxy appends to X-Forwarded-For, so login throttling is per visitor and addresses a
 // visitor adds themselves are ignored. Left at 0 (default) the header is ignored entirely.
 const trustProxy=config.trustProxy??0;
 if(!Number.isInteger(trustProxy)||trustProxy<0||trustProxy>5)throw new Error('TRUST_PROXY must be a whole number of proxy hops from 0 to 5.');
 if(trustProxy)app.set('trust proxy',trustProxy);
 // Sign-up and Settings carry the logo (up to 300 KB as base64); every other request stays small.
 const smallJson=express.json({limit:'32kb'}),logoJson=express.json({limit:'450kb'}),LOGO_PATHS=['/api/signup','/api/organization/logo'];
 app.disable('x-powered-by');app.use((req,res,next)=>(LOGO_PATHS.includes(req.path)?logoJson:smallJson)(req,res,next));
 app.use((_req,res,next)=>{res.set('X-Content-Type-Options','nosniff');res.set('Cache-Control','no-store');next();});
 app.get('/health',(_req,res)=>{res.json({status:'ok'});});
 app.get('/api/config',(_req,res)=>{res.json({demo:!!config.demo,organizationName});});
 const tokenOf=(req:express.Request)=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('careaxis='))?.slice(9)||'';
 const revokeSessions=(userId:string)=>{for(const [token,s] of sessions)if(s.user.id===userId)sessions.delete(token);};
 const startSession=(res:express.Response,user:SessionUser)=>{
  const now=Date.now();for(const [token,s] of sessions)if(s.expiry<now)sessions.delete(token);
  const token=randomBytes(32).toString('hex');sessions.set(token,{expiry:now+SESSION_MS,user});
  res.cookie('careaxis',token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',maxAge:SESSION_MS,path:'/'});
 };
 registerSignup(app,raw,startSession,config.email,tenant);
 const verifyOwner=(email:string,password:string)=>!!config.email&&email===config.email&&timingSafeEqual(hash,scryptSync(password,salt,64));
 registerSuperAdmin(app,{raw,defaultTenant:tenant,defaultName:organizationName,ownerEmail:config.email,verifyOwner,revokeUser:revokeSessions,
  revokeTenant:t=>{for(const [token,s] of sessions)if(s.user.tenant===t)sessions.delete(token);},resetTwoFactor:config.resetSuperAdmin2fa});

 app.post('/api/login',async(req,res)=>{
  const now=Date.now(),ip=req.ip||'local';let bucket=attempts.get(ip);if(!bucket||bucket.until<now)bucket={count:0,until:now+900000};attempts.set(ip,bucket);
  if(bucket.count>=10){res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});return;}
  const {email,password}=req.body||{};
  let user:SessionUser|null=null;
  if(typeof email==='string'&&typeof password==='string'&&password.length<=256){
   if(email===config.email&&timingSafeEqual(hash,scryptSync(password,salt,64)))user=OWNER;
   else{
    // The email index says which workspace the account belongs to; accounts created before workspaces
    // existed are found in the default workspace.
    const wanted=email.trim().toLowerCase(),account=await findAccount(raw,wanted),home=account?.tenant??tenant;
    const stored=(await raw.list('users',home)).find(u=>u.email===wanted);
    // Same password-hashing work whether or not the email exists, so response time does not reveal accounts.
    const ok=verifyPassword(password,stored?.passwordHash??DUMMY_HASH);
    if(stored?.active&&ok){
     // A suspended clinic still signs in: it sees its records read-only and can pay its dues.
     user=sessionUserOf(stored,home);
     raw.update('users',home,stored.id,{lastLoginAt:new Date().toISOString()}).catch(()=>{});
    }
   }
  }
  if(!user){bucket.count++;res.status(401).json({error:'Incorrect email or password.'});return;}
  attempts.delete(ip);startSession(res,user);res.json({name:user.name});
 });

 // Every /api request: signed in, not cross-site for writes, and allowed by the user's role.
 app.use('/api',(req,res,next)=>{
  const session=sessions.get(tokenOf(req));
  if(!session||session.expiry<Date.now()){res.status(401).json({error:'Please sign in.'});return;}
  if(!['GET','HEAD'].includes(req.method)&&req.headers['sec-fetch-site']==='cross-site'){res.status(403).json({error:'Cross-site request rejected.'});return;}
  const needed=requiredCapability(req.method,req.originalUrl.split('?')[0]);
  const allowed=needed===null||(needed===undefined?session.user.role==='admin':can(session.user,needed));
  if(!allowed){res.status(403).json({error:'Your role does not allow this action. Ask an administrator if you need access.'});return;}
  const path=req.originalUrl.split('?')[0];
  const proceed=async()=>{const branch=await requestBranch(raw,session.user,req,path);runAs({...session.user,branch},()=>next());};
  // A workspace whose trial ended without a paid or pending subscription, or that the super admin
  // suspended, is read-only: it can view its records, edit its own profile and submit a payment.
  if(session.user.tenant!==tenant&&!SUBSCRIPTION_OPEN.has(req.method+' '+path)){
   raw.list('organizations',PLATFORM).then(orgs=>{
    const org=orgs.find(o=>o.id===session.user.tenant);
    const state=org?subscriptionState(org):null;
    if(!state||(state.blocked&&!['GET','HEAD'].includes(req.method))){
     res.status(402).json({error:state?.status==='suspended'?'Your subscription is suspended. Please pay your dues in Settings to continue.':'Your free trial has ended. Submit your subscription payment in Settings to continue.'});return;
    }
    return proceed();
   }).catch(next);
   return;
  }
  proceed().catch(next);
 });
 app.post('/api/logout',(req,res)=>{sessions.delete(tokenOf(req));res.clearCookie('careaxis',{path:'/'}).json({ok:true});});
 registerIdempotency(app);
 // Unfinished forms are kept in the browser tab encrypted with this key. It is different for every user and
 // workspace and only sent to that signed-in user, so nobody else can read the draft. It changes when the server restarts.
 const draftSecret=randomBytes(32),draftKeyOf=(u:SessionUser,use:string)=>createHmac('sha256',draftSecret).update(JSON.stringify([use,u.tenant,u.id])).digest();
 const organizations=registerOrganization(app,raw,tenant,organizationName);
 // The main workspace belongs to the platform owner and has no subscription, so its branches are not limited by a plan.
 const mayAddBranches=(org:Data|null)=>!org||planOf(org).branches;
 registerBranches(app,store,tenant,async()=>mayAddBranches(await organizations.orgOf(currentUser().tenant)));
 app.get('/api/me',async(req,res)=>{
  const session=sessions.get(tokenOf(req)),u=currentUser(),stored=u.owner?null:(await store.list('users',tenant)).find(x=>x.id===u.id);
  const org=await organizations.orgOf(u.tenant);
  res.json({name:u.name,email:u.email,phone:stored?.phone||'',role:u.role,roleLabel:ROLE_LABELS[u.role],owner:u.owner,accountOwner:!!stored?.accountOwner,doctorId:u.doctorId,capabilities:CAPABILITIES[u.role],
   // Milliseconds left rather than a clock time, so a wrong clock on the computer does not matter.
   sessionEndsIn:Math.max(0,(session?.expiry??0)-Date.now()),draft:{scope:draftKeyOf(u,'scope').toString('hex').slice(0,24),key:draftKeyOf(u,'key').toString('base64')},
   branch:currentBranch(),branches:(await branchList(store,tenant)).map(b=>({...b,mine:mayUse(u,b.id)})),canAddBranches:u.role==='admin'&&mayAddBranches(org),
   organization:await organizations.summary(org)});
 });
 // Users edit their own name and phone. Email and role are changed by an administrator.
 app.patch('/api/me',async(req,res)=>{
  const u=currentUser();
  if(u.owner)fail('The owner account is set in the server settings.');
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(b).filter(k=>!['name','phone'].includes(k));
  if(unknown.length||!Object.keys(b).length)fail(unknown.length?`Unknown fields: ${unknown.join(', ')}.`:'Send your name or phone.');
  const changes:Record<string,string>={};
  if('name' in b){if(typeof b.name!=='string'||b.name.trim().length<2||b.name.trim().length>100)fail('Name must be 2–100 characters.');changes.name=b.name.trim().replace(/\s+/g,' ');}
  if('phone' in b){const p=typeof b.phone==='string'?b.phone.trim():'';if(p&&!/^\+?[0-9]{10,15}$/.test(p))fail('Phone must be 10–15 digits, optionally starting with +.');changes.phone=p;}
  const stored=(await store.list('users',tenant)).find(x=>x.id===u.id);
  if(!stored)fail('Your account was not found.',404);
  const updated=await store.update('users',tenant,u.id,{...changes,updatedAt:new Date().toISOString(),updatedBy:u.email});
  if(stored.doctorId&&changes.name)await store.update('doctors',tenant,stored.doctorId,{name:changes.name,updatedAt:new Date().toISOString(),updatedBy:u.email});
  if(changes.name)for(const s of sessions.values())if(s.user.id===u.id)s.user={...s.user,name:changes.name};
  res.json({name:updated!.name,phone:updated!.phone||''});
 });
 app.post('/api/me/password',async(req,res)=>{
  const u=currentUser();
  if(u.owner)fail('The owner password is set in the server settings (ADMIN_PASSWORD).');
  const stored=(await store.list('users',tenant)).find(x=>x.id===u.id);
  if(!stored||typeof req.body?.currentPassword!=='string'||!verifyPassword(req.body.currentPassword,stored.passwordHash))fail('Your current password is not correct.');
  await store.update('users',tenant,u.id,{passwordHash:hashPassword(validPassword(req.body?.newPassword)),updatedAt:new Date().toISOString(),updatedBy:u.email});
  // End the user's other sessions (for example a forgotten sign-in elsewhere); keep this one.
  const current=tokenOf(req);for(const [token,s] of sessions)if(s.user.id===u.id&&token!==current)sessions.delete(token);
  res.json({ok:true});
 });

 // Doctors see only patients assigned to them, and those patients' orders.
 const doctorPatientIds=async()=>{const u=currentUser();if(u.role!=='doctor')return null;return new Set((await store.list('patients',tenant)).filter(p=>p.doctorId&&p.doctorId===u.doctorId).map(p=>p.id as string));};
 // The same scoping for one patient's record, suggestions and edits.
 app.use('/api/patients/:id',async(req,res,next)=>{
  const mine=await doctorPatientIds();if(!mine||mine.has(String(req.params.id))){next();return;}
  res.status(404).json({error:'Patient not found.'});
 });
 app.use('/api/orders/:id',async(req,res,next)=>{
  const mine=await doctorPatientIds();if(!mine){next();return;}
  const order=(await store.list('orders',tenant)).find(o=>o.id===req.params.id);
  if(!order||!mine.has(order.patientId)){res.status(404).json({error:'Order not found.'});return;}
  next();
 });

 const actorOf=currentActor,notifier=createNotifier(store,tenant);
 const assigned=(patient:Data)=>notifier.toDoctorOf(patient.doctorId,{type:'patient.assigned',params:{patientName:patient.name,mrn:patient.mrn},patientId:patient.id});
 registerNotifications(app,store,tenant);
 registerDashboard(app,store,tenant,doctorPatientIds);
 registerClinical(app,store,tenant,notifier,doctorPatientIds);
 registerUsers(app,store,tenant,config.email,revokeSessions,email=>emailInUse(raw,tenant,email));
 registerLabPackages(app,store,tenant,actorOf);
 registerCatalog(app,store,tenant,actorOf);
 // Until a laboratory saves its own report header, it starts from the workspace's sign-up details.
 registerReportSettings(app,store,tenant,async()=>{const org=await organizations.orgOf(currentUser().tenant);return org?{address:[org.address,org.city].filter(Boolean).join(', '),phone:org.phone||'',email:org.email||''}:{};});
 registerVisits(app,store,tenant,actorOf);
 registerSamples(app,store,tenant,actorOf);
 registerDoctors(app,store,tenant,actorOf);
 registerDental(app,store,tenant,actorOf);
 registerDentalChart(app,store,tenant,actorOf);
 const {makeSale}=registerPharmacy(app,store,tenant,actorOf,notifier);
 registerCheckout(app,store,tenant,actorOf,makeSale);
 registerAccounting(app,store,tenant,actorOf);

 const strip=({dedupe,...p}:Data)=>p;
 const findPatient=async(id:string)=>{const p=(await store.list('patients',tenant)).find(x=>x.id===id);if(!p)fail('Patient not found.',404);return p;};
 app.get('/api/patients',async(_req,res)=>{const mine=await doctorPatientIds();res.json((await store.list('patients',tenant)).filter(p=>!mine||mine.has(p.id)).map(strip));});
 // Name + phone and CNIC must be unique among other patients (excludeId is the patient being edited).
 const checkDuplicates=async(fields:{name:string;phone:string;cnic:string},excludeId?:string)=>{
  const others=(await store.list('patients',tenant)).filter(p=>p.id!==excludeId);
  if(fields.phone&&others.some(p=>p.phone===fields.phone&&String(p.name).toLowerCase()===fields.name.toLowerCase()))fail409('A patient with this name and phone number is already registered.');
  if(fields.cnic&&others.some(p=>p.cnic===fields.cnic))fail409('A patient with this CNIC is already registered.');
 };
 app.post('/api/patients',async(req,res)=>{
  const fields=parsePatient(req.body);
  const doctorId=await resolveDoctorId(store,tenant,fields.doctorId);
  // Without phone or CNIC there is nothing reliable to compare; the web form warns about similar names.
  await checkDuplicates(fields);
  const id=randomUUID();
  const patient=await store.add('patients',tenant,{id,mrn:'CA-'+id.slice(0,8).toUpperCase(),...fields,doctorId,createdAt:new Date().toISOString(),createdBy:currentActor(),...(fields.phone?{dedupe:fields.name.toLowerCase()+':'+fields.phone}:{})});
  if(patient.doctorId)await assigned(patient);
  // The patient is saved even if the fee bill fails; the slip dialog can create it again.
  const visit=await createVisit(store,tenant,patient,currentActor()).catch(()=>null);
  res.status(201).json({...strip(patient),...(visit?{visit}:{})});
 });
 // Edits every registration field except the MR number and registration date; each change is recorded.
 // Existing lab orders keep the patient name they were created with.
 app.put('/api/patients/:id',async(req,res)=>{
  const fields=parsePatient(req.body);
  const patient=(await store.list('patients',tenant)).find(p=>p.id===String(req.params.id));
  if(!patient){res.status(404).json({error:'Patient not found.'});return;}
  const doctorId=fields.doctorId===patient.doctorId?patient.doctorId:await resolveDoctorId(store,tenant,fields.doctorId);
  await checkDuplicates(fields,patient.id);
  const next:Record<string,unknown>={...fields,doctorId};
  const changes=Object.fromEntries(Object.entries(next).filter(([k,v])=>k!=='age'&&(patient[k]??(k==='dob'||k==='doctorId'?null:''))!==v).map(([k,v])=>[k,{from:patient[k]??null,to:v}]));
  if(!Object.keys(changes).length){res.json(strip(patient));return;}
  const at=new Date().toISOString(),actor=currentActor();
  const updated=await store.update('patients',tenant,patient.id,{...next,dedupe:fields.phone?fields.name.toLowerCase()+':'+fields.phone:null,updatedAt:at,updatedBy:actor,history:[...(patient.history||[]),{at,actor,changes}]});
  if(updated?.doctorId&&changes.doctorId)await assigned(updated);
  res.json(strip(updated!));
 });
 // Only the assigned doctor changes here (used by the quick "Assign doctor" action).
 app.patch('/api/patients/:id',async(req,res)=>{
  const body=req.body&&typeof req.body==='object'?req.body:{};
  if(Object.keys(body).length!==1||!('doctorId' in body)){res.status(400).json({error:'Only the assigned doctor can be changed.'});return;}
  const patient=await findPatient(String(req.params.id));
  const doctorId=await resolveDoctorId(store,tenant,body.doctorId);
  const updated=(await store.update('patients',tenant,patient.id,{doctorId,doctorAssignedAt:new Date().toISOString(),updatedBy:currentActor()}))!;
  if(doctorId&&doctorId!==patient.doctorId)await assigned(updated);
  res.json(strip(updated));
 });
 // Permanent delete only for patients registered by mistake: no lab orders, pharmacy sales or payments.
 // Patients with records are archived instead, so medical and accounting history is kept.
 app.delete('/api/patients/:id',async(req,res)=>{
  const patient=await findPatient(String(req.params.id));
  const count=(kind:string)=>acrossBranches(async()=>(await store.list(kind,tenant)).filter(o=>o.patientId===patient.id).length);
  const orders=await count('orders'),sales=await count('pharmacySales');
  if(orders||sales)fail409(`${patient.name} has ${orders} lab order${orders===1?'':'s'} and ${sales} pharmacy sale${sales===1?'':'s'}, so the record cannot be deleted. Archive the patient instead.`);
  if(!(await store.remove('patients',tenant,patient.id)))fail('Patient not found.',404);
  res.json({ok:true});
 });
 app.post('/api/patients/:id/archive',async(req,res)=>{
  const patient=await findPatient(String(req.params.id));
  const reason=req.body?.reason===undefined||req.body?.reason===''?'':typeof req.body.reason==='string'&&req.body.reason.trim().length<=200?req.body.reason.trim():fail('Reason must be up to 200 characters.');
  res.json(strip((await store.update('patients',tenant,patient.id,{archived:true,archiveReason:reason,archivedAt:new Date().toISOString(),archivedBy:currentActor()}))!));
 });
 app.post('/api/patients/:id/restore',async(req,res)=>{
  const patient=await findPatient(String(req.params.id));
  res.json(strip((await store.update('patients',tenant,patient.id,{archived:false,restoredAt:new Date().toISOString(),restoredBy:currentActor()}))!));
 });

 app.get('/api/orders',async(_req,res)=>{const mine=await doctorPatientIds();res.json((await store.list('orders',tenant)).filter(o=>!mine||mine.has(o.patientId)));});
 app.post('/api/orders',async(req,res)=>{
  const {patientId,testIds=[],packageIds=[],suggestionId}=req.body||{},patient=(await store.list('patients',tenant)).find(p=>p.id===patientId);
  const distinct=(v:unknown,max:number)=>Array.isArray(v)&&v.length<=max&&new Set(v).size===v.length&&v.every(id=>typeof id==='string');
  if(!patient||!distinct(testIds,20)||!distinct(packageIds,10)||!(testIds.length+packageIds.length)){res.status(400).json({error:'Select an existing patient and valid, distinct tests.'});return;}
  if(patient.archived){res.status(400).json({error:'This patient is archived. Restore the patient before creating an order.'});return;}
  // Orders keep a snapshot of each test (name, sample, price…) taken from the current catalog.
  const suggestion=await pendingSuggestion(store,tenant,suggestionId,'tests',patient.id);
  const resolved=await orderSelection(store,tenant,testIds,packageIds);if(!resolved.tests){res.status(400).json({error:resolved.error});return;}
  const tests=resolved.tests,id=randomUUID(),at=new Date().toISOString();
  // Samples are created first: if this request fails part-way, unused samples point at an order that does not exist and cannot be collected.
  const sampleIds=await createSamples(store,tenant,id,tests,at);
  const order=await store.add('orders',tenant,{id,number:'LAB-'+id.slice(0,8).toUpperCase(),patientId,patientName:patient.name,tests,...(resolved.packages.length?{packages:resolved.packages}:{}),total:resolved.total,status:'Ordered',createdAt:at,sampleTracking:true,sampleIds,...(suggestion?{suggestionId:suggestion.id}:{}),history:[{status:'Ordered',at,actor:currentActor()}]});
  await completeSuggestion(store,tenant,suggestion,{orderId:order.id,orderNumber:order.number},currentActor());
  res.status(201).json(order);
 });
 app.patch('/api/orders/:id',async(req,res)=>{
  const order=(await store.list('orders',tenant)).find(o=>o.id===req.params.id);if(!order){res.status(404).json({error:'Order not found.'});return;}
  const next:Record<string,string>={Ordered:'Collected',Collected:'Processing'};if(next[order.status]!==req.body?.status){res.status(order.status===req.body?.status?409:400).json({error:'Invalid transition. Refresh the order to see its current stage.'});return;}
  // Sample-tracked orders reach Collected only through sample collection. Orders created before
  // sample tracking (no sampleTracking flag) keep the original manual step.
  if(order.sampleTracking&&order.status==='Ordered'&&!(await allSamplesCollected(store,tenant,order))){res.status(409).json({error:'Collect each sample first. The order moves to Collected when its last sample is collected.'});return;}
  const updated=await store.update('orders',tenant,order.id,{status:req.body.status,history:[...order.history,{status:req.body.status,at:new Date().toISOString(),actor:currentActor()}]},order.status);
  if(!updated){res.status(409).json({error:'This order changed. Refresh before continuing.'});return;}res.json(updated);
 });
 registerResults(app,store,tenant,actorOf,notifier,doctorPatientIds);
 app.use((error:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(error.status||500).json({error:error.status?error.message:'An unexpected error occurred.'});});return app;
}
