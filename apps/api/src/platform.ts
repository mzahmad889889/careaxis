import type { Express, Request, Response } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { currentUser, type SessionUser } from './access.js';
import { hashPassword, validPassword } from './users.js';
import { BUILT_IN_STARTER } from './starter-medicines.js';
export const BUILT_IN_COUNT=BUILT_IN_STARTER.length;
// The built-in list is used when the server enables it (the production server does; tests opt in).
let builtInStarter=false;
export const setBuiltInStarter=(on:boolean)=>{builtInStarter=on;};
export const builtInStarterOn=()=>builtInStarter;

// Workspaces (organizations) and their subscriptions.
// Every clinic that signs up gets its own workspace id ("tenant"); all of its records are stored under
// that id. Platform-wide records (the email index, workspaces, plans) live under PLATFORM, which no
// workspace can reach through the normal data routes.
export const PLATFORM='_platform';
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,PHONE=/^\+?[0-9]{10,15}$/;
export const text=(v:unknown,label:string,min:number,max:number)=>{if((v===undefined||v===null||v==='')&&min===0)return '';if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);return v.trim().replace(/\s+/g,' ');};
export const normalEmail=(v:unknown)=>{const e=typeof v==='string'?v.trim().toLowerCase():'';if(!EMAIL.test(e)||e.length>120)fail('Enter a valid email address.');return e;};
export const PAYMENT_METHODS=['Bank transfer','JazzCash','EasyPaisa'];
const DAY=86_400_000;

// --- Email index: one sign-in email per person across all workspaces --------------------------------
// The record id is the email, so the store's unique id makes claiming an email atomic.
export async function claimEmail(store:Store,email:string,tenant:string,userId:string){
 try{await store.add('accounts',PLATFORM,{id:email,email,tenant,userId,createdAt:new Date().toISOString()});}
 catch(e:any){if(e.status===409)fail('Another account already uses this email.',409);throw e;}
}
export const findAccount=async(store:Store,email:string)=>(await store.list('accounts',PLATFORM)).find(a=>a.id===email);
/**
 * True when the email already signs in somewhere: in the index, or as an account in the default workspace
 * created before the index existed (those are not indexed, so they are checked directly).
 */
export async function emailInUse(raw:Store,defaultTenant:string,email:string){
 return !!(await findAccount(raw,email))||(await raw.list('users',defaultTenant)).some(u=>u.email===email);
}
export const releaseEmail=(store:Store,email:string)=>store.remove('accounts',PLATFORM,email).catch(()=>false);

// --- Platform settings: set by the server owner, starting from the plans below. Bank details are never preset. ---
// A plan records what a clinic pays for. It does not switch any feature on or off: every clinic has all of them.
export const MODULES=['clinic','lab','pharmacy','dental','accounting'];
export type Plan={id:string;name:string;price:number;description:string;modules:string[];branches:boolean};
export type PlatformSettings={trialDays:number;plans:Plan[];setupFee:number;modulePrices:Record<string,number>;paymentInstructions:string;signupOpen:boolean};
const DEFAULT_PLANS:Plan[]=[
 {id:'basic',name:'Basic',price:3000,description:'For a small clinic or laboratory.',modules:['clinic','lab'],branches:false},
 {id:'pro',name:'Pro',price:5000,description:'Every module, for one clinic.',modules:MODULES,branches:false},
 {id:'premium',name:'Premium',price:15000,description:'For more than one branch.',modules:MODULES,branches:true},
];
const PRO=DEFAULT_PLANS[1];
const DEFAULT_SETTINGS:PlatformSettings={trialDays:14,plans:DEFAULT_PLANS,setupFee:20000,modulePrices:Object.fromEntries(MODULES.map(m=>[m,1500])),paymentInstructions:'',signupOpen:true};
export async function platformSettings(store:Store):Promise<PlatformSettings>{
 const s=(await store.list('settings',PLATFORM)).find(x=>x.id==='platform');
 if(!s)return DEFAULT_SETTINGS;
 // Settings saved before plans had modules: those plans include everything. With no plans saved, the built-in ones apply.
 const plans=(s.value.plans||[]).map((p:Data)=>({...p,modules:p.modules||MODULES,branches:!!p.branches})) as Plan[];
 return {...DEFAULT_SETTINGS,...s.value,plans:plans.length?plans:DEFAULT_PLANS};
}
export function parseSettings(b:any):PlatformSettings{
 if(!b||typeof b!=='object')fail('Send the platform settings.');
 const unknown=Object.keys(b).filter(k=>!['trialDays','plans','setupFee','modulePrices','paymentInstructions','signupOpen'].includes(k));
 if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
 if(!Number.isInteger(b.trialDays)||b.trialDays<1||b.trialDays>90)fail('Trial length must be 1–90 days.');
 if(typeof b.signupOpen!=='boolean')fail('Sign-up open must be true or false.');
 if(!Array.isArray(b.plans)||b.plans.length>6)fail('Add up to 6 plans.');
 const rupees=(v:unknown,label:string,min:number)=>{if(!Number.isInteger(v)||(v as number)<min||(v as number)>10_000_000)fail(`${label} must be a whole number of rupees from ${min} to 10,000,000.`);return v as number;};
 const setupFee=b.setupFee===undefined?DEFAULT_SETTINGS.setupFee:rupees(b.setupFee,'Installation fee',0);
 const given=b.modulePrices===undefined?DEFAULT_SETTINGS.modulePrices:b.modulePrices;
 if(!given||typeof given!=='object'||Object.keys(given).some(k=>!MODULES.includes(k)))fail('Send a price for each module.');
 const modulePrices=Object.fromEntries(MODULES.map(m=>[m,rupees(given[m],'Module price',1)]));
 const ids=new Set<string>(['custom']);
 const plans=b.plans.map((p:any)=>{
  if(!p||typeof p!=='object')fail('Each plan needs a name and a monthly price.');
  const id=typeof p.id==='string'&&/^[a-z0-9-]{1,40}$/.test(p.id)?p.id:randomUUID().slice(0,8);
  if(ids.has(id))fail('Each plan needs its own id.');ids.add(id);
  if(!Number.isInteger(p.price)||p.price<1||p.price>10_000_000)fail('Plan price must be a whole number of rupees from 1 to 10,000,000.');
  return {id,name:text(p.name,'Plan name',2,60),price:p.price,description:text(p.description,'Plan description',0,200),modules:p.modules===undefined?MODULES:parseModules(p.modules),branches:p.branches===true};
 });
 return {trialDays:b.trialDays,plans,setupFee,modulePrices,paymentInstructions:text(b.paymentInstructions,'Payment instructions',0,1000),signupOpen:b.signupOpen};
}

/** Module ids, checked and in a fixed order. */
function parseModules(v:unknown):string[]{
 if(!Array.isArray(v)||!v.length||v.some(m=>!MODULES.includes(m))||new Set(v).size!==v.length)fail('Choose at least one module.');
 return MODULES.filter(m=>(v as string[]).includes(m));
}
/** Price of a custom plan: the sum of its modules, but never more than a plan that has all of them. */
export const customPrice=(modules:string[],s:PlatformSettings)=>Math.min(modules.reduce((n,m)=>n+s.modulePrices[m],0),...s.plans.filter(p=>modules.every(m=>p.modules.includes(m))).map(p=>p.price));
/** The plan a clinic chose, with the price worked out here and never taken from the request. */
export function choosePlan(b:any,s:PlatformSettings){
 if(b?.planId==='custom'){const modules=parseModules(b.modules);return {planId:'custom',planName:'Custom',planPrice:customPrice(modules,s),modules,branches:false};}
 const plan=s.plans.find(p=>p.id===b?.planId);
 if(!plan)fail('Choose one of the available plans.');
 return {planId:plan.id,planName:plan.name,planPrice:plan.price,modules:plan.modules,branches:plan.branches};
}
/** A workspace's plan. Those from before plans existed, and the main workspace, are on Pro. */
export const planOf=(org:Data|null)=>org?.planId?{id:org.planId as string,name:org.planName as string,price:(org.planPrice??null) as number|null,modules:(org.modules||MODULES) as string[],branches:!!org.branches}
 :{id:PRO.id,name:PRO.name,price:PRO.price,modules:PRO.modules,branches:PRO.branches};
/** The installation fee is paid once: with the first payment. */
export const setupDue=(org:Data)=>!(org.payments||[]).some((p:Data)=>p.status==='approved');

// --- Subscription state -------------------------------------------------------------------------
// A suspended clinic counts as expired: it can sign in and view its records, but cannot change anything
// until its dues are paid. Suspension wins over a paid period, a trial and a payment under review.
export function subscriptionState(org:Data,now=Date.now()){
 const paid=!!org.paidUntil&&Date.parse(org.paidUntil)>now;
 const trial=!!org.trialEndsAt&&Date.parse(org.trialEndsAt)>now;
 const pending=(org.payments||[]).some((p:Data)=>p.status==='pending');
 const status=org.suspended?'suspended':paid?'active':pending?'pending':trial?'trial':'expired';
 const until=status==='suspended'?null:paid?org.paidUntil:org.trialEndsAt;
 return {status,until:until||null,daysLeft:until?Math.max(0,Math.ceil((Date.parse(until)-now)/DAY)):0,blocked:status==='expired'||status==='suspended',suspendReason:org.suspended?org.suspendReason||'':''};
}
export const addMonths=(fromMs:number,months:number)=>{const d=new Date(fromMs);d.setUTCMonth(d.getUTCMonth()+months);return d.toISOString();};

// --- Logo: PNG, JPEG or WebP only (never SVG), checked by its file signature -----------------------
const LOGO_MAX=300_000;
export function parseLogo(v:unknown){
 if(v===undefined||v===null||v==='')return null;
 const m=typeof v==='string'?v.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/):null;
 if(!m)fail('The logo must be a PNG, JPEG or WebP image.');
 const bytes=Buffer.from(m[2],'base64');
 if(!bytes.length||bytes.length>LOGO_MAX)fail('The logo must be 300 KB or smaller.');
 const sig=m[1]==='image/png'?bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))
  :m[1]==='image/jpeg'?bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff
  :bytes.subarray(0,4).toString('latin1')==='RIFF'&&bytes.subarray(8,12).toString('latin1')==='WEBP';
 if(!sig)fail('The logo file is not a valid image of the stated type.');
 return {mime:m[1],data:m[2]};
}

function parsePayment(b:any,settings:PlatformSettings){
 if(!b||typeof b!=='object')fail('Send the payment details.');
 const plan=choosePlan(b,settings);
 if(!PAYMENT_METHODS.includes(b.method))fail(`Choose a payment method: ${PAYMENT_METHODS.join(', ')}.`);
 if(typeof b.amount!=='number'||!Number.isFinite(b.amount)||b.amount<=0||b.amount>10_000_000)fail('Enter the amount you paid in rupees.');
 const reference=text(b.reference,'Transaction ID',4,60);
 return {id:randomUUID(),...plan,method:b.method,amount:b.amount,reference,status:'pending'};
}

// --- Starter medicine list -------------------------------------------------------------------------
// New and empty pharmacies start from the starter list with stock 0: the built-in list, unless the super
// admin replaced it with the main workspace's medicines. Quantities are never copied.
const medKey=(m:{name:string;strength?:string;form:string})=>[m.name,m.strength||'',m.form].map(x=>String(x).trim().toLowerCase().replace(/\s+/g,' ')).join('|');
export async function starterList(raw:Store):Promise<Data[]>{return (await raw.list('starter',PLATFORM)).find(x=>x.id==='medicines')?.items||(builtInStarter?BUILT_IN_STARTER:[]);}
/** Adds starter medicines a workspace does not have yet (same name, strength and form), with stock 0. */
export async function loadStarter(raw:Store,tenant:string,actor:string){
 const items=await starterList(raw);
 const existing=await raw.list('medicines',tenant);
 const have=new Set(existing.map(m=>medKey(m as any))),codes=new Set(existing.map(m=>m.barcode).filter(Boolean));
 const at=new Date().toISOString();let added=0;
 for(const s of items){
  if(have.has(medKey(s as any)))continue;have.add(medKey(s as any));
  await raw.add('medicines',tenant,{id:randomUUID(),name:s.name,strength:s.strength||'',form:s.form,price:s.price,discount:s.discount||0,sellPrice:null,barcode:s.barcode&&!codes.has(s.barcode)?(codes.add(s.barcode),s.barcode):'',stock:0,reorderLevel:s.reorderLevel||0,expiry:'',active:true,rev:0,createdAt:at,updatedAt:at,updatedBy:actor,fromStarter:true});
  added++;
 }
 return {added,skipped:items.length-added};
}

export type SessionStarter=(res:Response,user:SessionUser)=>void;

/** Public routes: sign-up options and the 3-step sign-up itself. Registered before the sign-in check. */
export function registerSignup(app:Express,raw:Store,startSession:SessionStarter,ownerEmail:string,defaultTenant:string){
 const attempts=new Map<string,{count:number;until:number}>();
 app.get('/api/signup/options',async(_req,res)=>{
  const s=await platformSettings(raw);
  res.json({open:s.signupOpen,trialDays:s.trialDays,plans:s.plans,setupFee:s.setupFee,modulePrices:s.modulePrices,paymentInstructions:s.paymentInstructions,paymentMethods:PAYMENT_METHODS});
 });
 app.post('/api/signup',async(req:Request,res:Response)=>{
  const now=Date.now(),ip=req.ip||'local';
  let bucket=attempts.get(ip);if(!bucket||bucket.until<now)bucket={count:0,until:now+3_600_000};
  if(bucket.count>=5)fail('Too many sign-ups from this network. Try again in an hour.',429);
  const settings=await platformSettings(raw);
  if(!settings.signupOpen)fail('New sign-ups are closed. Contact the CareAxis team.',403);
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(b).filter(k=>!['organizationName','ownerName','email','phone','password','address','city','logo','plan','payment'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const organizationName=text(b.organizationName,'Business name',2,100),ownerName=text(b.ownerName,'Your name',2,100);
  const email=normalEmail(b.email),password=validPassword(b.password);
  const phone=text(b.phone,'Phone',10,16);if(!PHONE.test(phone))fail('Phone must be 10–15 digits, optionally starting with +.');
  const address=text(b.address,'Address',0,200),city=text(b.city,'City',0,60),logo=parseLogo(b.logo);
  const payment=b.payment===undefined||b.payment===null?null:parsePayment(b.payment,settings);
  // With a payment, its plan counts.
  const plan=payment?{planId:payment.planId,planName:payment.planName,planPrice:payment.planPrice,modules:payment.modules,branches:payment.branches}:b.plan===undefined?{}:choosePlan(b.plan,settings);
  if(email===ownerEmail.toLowerCase()||await emailInUse(raw,defaultTenant,email))fail('Another account already uses this email.',409);
  bucket.count++;attempts.set(ip,bucket);
  const tenant='org_'+randomBytes(9).toString('hex'),userId=randomUUID(),at=new Date(now).toISOString();
  await claimEmail(raw,email,tenant,userId);
  try{
   await raw.add('organizations',PLATFORM,{id:tenant,name:organizationName,email,phone,address,city,ownerUserId:userId,hasLogo:!!logo,...plan,
    trialEndsAt:new Date(now+settings.trialDays*DAY).toISOString(),paidUntil:null,
    payments:payment?[{...payment,submittedAt:at,submittedBy:email}]:[],createdAt:at});
   if(logo)await raw.add('logos',PLATFORM,{id:tenant,...logo});
   // The starter medicine list is best effort: a failure here never blocks the sign-up.
   try{await loadStarter(raw,tenant,email);}catch{/* the clinic can load it later from Pharmacy */}
   await raw.add('users',tenant,{id:userId,name:ownerName,email,role:'admin',phone,doctorId:null,active:true,accountOwner:true,passwordHash:hashPassword(password),createdAt:at,createdBy:email,updatedAt:at});
  }catch(e){await releaseEmail(raw,email);throw e;}
  startSession(res,{id:userId,name:ownerName,email,role:'admin',doctorId:null,owner:false,tenant});
  res.status(201).json({ok:true});
 });
}

/** Signed-in routes: the user's own workspace and its subscription payments. */
export function registerOrganization(app:Express,raw:Store,defaultTenant:string,defaultName:string){
 const orgOf=async(tenant:string)=>tenant===defaultTenant?null:(await raw.list('organizations',PLATFORM)).find(o=>o.id===tenant)||null;
 // The main workspace has no organization record, so whether it has a logo is kept with the platform settings.
 const mainLogo='logo:'+defaultTenant;
 // logoVersion is part of the logo's address in the web app, so a changed logo is never shown from the browser's cache.
 const summary=async(org:Data|null)=>org?{name:org.name,hasLogo:!!org.hasLogo,logoVersion:org.hasLogo?org.logoAt||org.createdAt:null,email:org.email,phone:org.phone,address:org.address,city:org.city,payments:org.payments||[],plan:planOf(org),setupDue:setupDue(org),...subscriptionState(org)}
  :{name:defaultName,...await (async()=>{const at=(await raw.list('settings',PLATFORM)).find(x=>x.id===mainLogo)?.logoAt||null;return {hasLogo:!!at,logoVersion:at};})(),status:'active',until:null,daysLeft:null,blocked:false,payments:[],plan:planOf(null)};

 app.get('/api/organization',async(_req,res)=>{
  const u=currentUser(),org=await orgOf(u.tenant);
  const s=await summary(org);
  // Only workspace administrators see payment history.
  res.json(u.role==='admin'?s:{...s,payments:undefined,email:undefined,phone:undefined});
 });
 app.get('/api/organization/logo',async(_req,res)=>{
  const logo=(await raw.list('logos',PLATFORM)).find(l=>l.id===currentUser().tenant);
  if(!logo){res.status(404).json({error:'No logo.'});return;}
  res.set('Content-Type',logo.mime).set('Content-Disposition','inline').set('Cache-Control','private, max-age=300').send(Buffer.from(logo.data,'base64'));
 });
 // Saves what the logo route above serves. Administrators only (no route rule), and always their own workspace.
 const markLogo=async(tenant:string,at:string|null)=>{
  if(tenant!==defaultTenant){if(!await raw.update('organizations',PLATFORM,tenant,{hasLogo:!!at,logoAt:at}))fail('Workspace not found.',404);return;}
  if(!await raw.update('settings',PLATFORM,mainLogo,{logoAt:at}))await raw.add('settings',PLATFORM,{id:mainLogo,logoAt:at});
 };
 app.put('/api/organization/logo',async(req,res)=>{
  const u=currentUser(),b=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(b).filter(k=>k!=='logo');if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const logo=parseLogo(b.logo);if(!logo)fail('Choose a PNG, JPEG or WebP image.');
  const at=new Date().toISOString(),saved={...logo,updatedAt:at,updatedBy:u.email};
  if(!await raw.update('logos',PLATFORM,u.tenant,saved))await raw.add('logos',PLATFORM,{id:u.tenant,...saved});
  await markLogo(u.tenant,at);res.json({hasLogo:true,logoVersion:at});
 });
 app.delete('/api/organization/logo',async(_req,res)=>{
  const {tenant}=currentUser();await markLogo(tenant,null);await raw.remove('logos',PLATFORM,tenant);res.json({hasLogo:false,logoVersion:null});
 });
 app.post('/api/subscription/payment',async(req,res)=>{
  const u=currentUser(),org=await orgOf(u.tenant);
  if(!org)fail('This workspace is managed by the platform owner and has no subscription.',400);
  if((org.payments||[]).some((p:Data)=>p.status==='pending'))fail('A payment is already waiting for approval.',409);
  const payment={...parsePayment(req.body,await platformSettings(raw)),submittedAt:new Date().toISOString(),submittedBy:u.email};
  const updated=await raw.update('organizations',PLATFORM,org.id,{payments:[...(org.payments||[]),payment]});
  res.status(201).json(await summary(updated));
 });

 return {orgOf,summary};
}
