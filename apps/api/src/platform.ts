import type { Express, Request, Response } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { currentUser, type SessionUser } from './access.js';
import { hashPassword, validPassword } from './users.js';

// Workspaces (organizations) and their subscriptions.
// Every clinic that signs up gets its own workspace id ("tenant"); all of its records are stored under
// that id. Platform-wide records (the email index, workspaces, plans) live under PLATFORM, which no
// workspace can reach through the normal data routes.
export const PLATFORM='_platform';
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,PHONE=/^\+?[0-9]{10,15}$/;
const text=(v:unknown,label:string,min:number,max:number)=>{if((v===undefined||v===null||v==='')&&min===0)return '';if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);return v.trim().replace(/\s+/g,' ');};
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

// --- Platform settings: set by the server owner. Nothing is preset: no prices or bank details. -----------
export type Plan={id:string;name:string;price:number;description:string};
export type PlatformSettings={trialDays:number;plans:Plan[];paymentInstructions:string;signupOpen:boolean};
const DEFAULT_SETTINGS:PlatformSettings={trialDays:14,plans:[],paymentInstructions:'',signupOpen:true};
export async function platformSettings(store:Store):Promise<PlatformSettings>{
 const s=(await store.list('settings',PLATFORM)).find(x=>x.id==='platform');
 return s?{...DEFAULT_SETTINGS,...s.value}:DEFAULT_SETTINGS;
}
function parseSettings(b:any):PlatformSettings{
 if(!b||typeof b!=='object')fail('Send the platform settings.');
 const unknown=Object.keys(b).filter(k=>!['trialDays','plans','paymentInstructions','signupOpen'].includes(k));
 if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
 if(!Number.isInteger(b.trialDays)||b.trialDays<1||b.trialDays>90)fail('Trial length must be 1–90 days.');
 if(typeof b.signupOpen!=='boolean')fail('Sign-up open must be true or false.');
 if(!Array.isArray(b.plans)||b.plans.length>6)fail('Add up to 6 plans.');
 const ids=new Set<string>();
 const plans=b.plans.map((p:any)=>{
  if(!p||typeof p!=='object')fail('Each plan needs a name and a monthly price.');
  const id=typeof p.id==='string'&&/^[a-z0-9-]{1,40}$/.test(p.id)?p.id:randomUUID().slice(0,8);
  if(ids.has(id))fail('Each plan needs its own id.');ids.add(id);
  if(!Number.isInteger(p.price)||p.price<1||p.price>10_000_000)fail('Plan price must be a whole number of rupees from 1 to 10,000,000.');
  return {id,name:text(p.name,'Plan name',2,60),price:p.price,description:text(p.description,'Plan description',0,200)};
 });
 return {trialDays:b.trialDays,plans,paymentInstructions:text(b.paymentInstructions,'Payment instructions',0,1000),signupOpen:b.signupOpen};
}

// --- Subscription state -------------------------------------------------------------------------
export function subscriptionState(org:Data,now=Date.now()){
 const paid=!!org.paidUntil&&Date.parse(org.paidUntil)>now;
 const trial=!!org.trialEndsAt&&Date.parse(org.trialEndsAt)>now;
 const pending=(org.payments||[]).some((p:Data)=>p.status==='pending');
 const status=paid?'active':pending?'pending':trial?'trial':'expired';
 const until=paid?org.paidUntil:org.trialEndsAt;
 return {status,until:until||null,daysLeft:until?Math.max(0,Math.ceil((Date.parse(until)-now)/DAY)):0,blocked:status==='expired'};
}
const addMonths=(fromMs:number,months:number)=>{const d=new Date(fromMs);d.setUTCMonth(d.getUTCMonth()+months);return d.toISOString();};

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
 const plan=settings.plans.find(p=>p.id===b.planId);
 if(!plan)fail('Choose one of the available plans.');
 if(!PAYMENT_METHODS.includes(b.method))fail(`Choose a payment method: ${PAYMENT_METHODS.join(', ')}.`);
 if(typeof b.amount!=='number'||!Number.isFinite(b.amount)||b.amount<=0||b.amount>10_000_000)fail('Enter the amount you paid in rupees.');
 const reference=text(b.reference,'Transaction ID',4,60);
 return {id:randomUUID(),planId:plan.id,planName:plan.name,planPrice:plan.price,method:b.method,amount:b.amount,reference,status:'pending'};
}

// --- Starter medicine list -------------------------------------------------------------------------
// The platform owner can publish their own medicine list (names, forms, prices, discounts) as a starter
// list. New workspaces receive it with stock 0; existing workspaces can load it from the Pharmacy page.
// Quantities are never copied.
const medKey=(m:{name:string;strength?:string;form:string})=>[m.name,m.strength||'',m.form].map(x=>String(x).trim().toLowerCase().replace(/\s+/g,' ')).join('|');
export async function starterList(raw:Store):Promise<Data[]>{return (await raw.list('starter',PLATFORM)).find(x=>x.id==='medicines')?.items||[];}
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
  res.json({open:s.signupOpen,trialDays:s.trialDays,plans:s.plans,paymentInstructions:s.paymentInstructions,paymentMethods:PAYMENT_METHODS});
 });
 app.post('/api/signup',async(req:Request,res:Response)=>{
  const now=Date.now(),ip=req.ip||'local';
  let bucket=attempts.get(ip);if(!bucket||bucket.until<now)bucket={count:0,until:now+3_600_000};
  if(bucket.count>=5)fail('Too many sign-ups from this network. Try again in an hour.',429);
  const settings=await platformSettings(raw);
  if(!settings.signupOpen)fail('New sign-ups are closed. Contact the CareAxis team.',403);
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(b).filter(k=>!['organizationName','ownerName','email','phone','password','address','city','logo','payment'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const organizationName=text(b.organizationName,'Business name',2,100),ownerName=text(b.ownerName,'Your name',2,100);
  const email=normalEmail(b.email),password=validPassword(b.password);
  const phone=text(b.phone,'Phone',10,16);if(!PHONE.test(phone))fail('Phone must be 10–15 digits, optionally starting with +.');
  const address=text(b.address,'Address',0,200),city=text(b.city,'City',0,60),logo=parseLogo(b.logo);
  const payment=b.payment===undefined||b.payment===null?null:parsePayment(b.payment,settings);
  if(email===ownerEmail.toLowerCase()||await emailInUse(raw,defaultTenant,email))fail('Another account already uses this email.',409);
  bucket.count++;attempts.set(ip,bucket);
  const tenant='org_'+randomBytes(9).toString('hex'),userId=randomUUID(),at=new Date(now).toISOString();
  await claimEmail(raw,email,tenant,userId);
  try{
   await raw.add('organizations',PLATFORM,{id:tenant,name:organizationName,email,phone,address,city,ownerUserId:userId,hasLogo:!!logo,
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

/** Signed-in routes: the user's own workspace, payments, and the platform owner's subscription admin. */
export function registerOrganization(app:Express,raw:Store,defaultTenant:string,defaultName:string){
 const orgOf=async(tenant:string)=>tenant===defaultTenant?null:(await raw.list('organizations',PLATFORM)).find(o=>o.id===tenant)||null;
 const summary=(org:Data|null)=>org?{name:org.name,hasLogo:!!org.hasLogo,email:org.email,phone:org.phone,address:org.address,city:org.city,payments:org.payments||[],...subscriptionState(org)}
  :{name:defaultName,hasLogo:false,status:'active',until:null,daysLeft:null,blocked:false,payments:[]};
 const platformOnly=()=>{if(!currentUser().platformAdmin)fail('Only the platform owner can do this.',403);};

 app.get('/api/organization',async(_req,res)=>{
  const u=currentUser(),org=await orgOf(u.tenant);
  const s=summary(org);
  // Only workspace administrators see payment history.
  res.json(u.role==='admin'?s:{...s,payments:undefined,email:undefined,phone:undefined});
 });
 app.get('/api/organization/logo',async(_req,res)=>{
  const logo=(await raw.list('logos',PLATFORM)).find(l=>l.id===currentUser().tenant);
  if(!logo){res.status(404).json({error:'No logo.'});return;}
  res.set('Content-Type',logo.mime).set('Content-Disposition','inline').set('Cache-Control','private, max-age=300').send(Buffer.from(logo.data,'base64'));
 });
 app.post('/api/subscription/payment',async(req,res)=>{
  const u=currentUser(),org=await orgOf(u.tenant);
  if(!org)fail('This workspace is managed by the platform owner and has no subscription.',400);
  if((org.payments||[]).some((p:Data)=>p.status==='pending'))fail('A payment is already waiting for approval.',409);
  const payment={...parsePayment(req.body,await platformSettings(raw)),submittedAt:new Date().toISOString(),submittedBy:u.email};
  const updated=await raw.update('organizations',PLATFORM,org.id,{payments:[...(org.payments||[]),payment]});
  res.status(201).json(summary(updated));
 });

 app.get('/api/platform/settings',async(_req,res)=>{platformOnly();res.json(await platformSettings(raw));});
 app.put('/api/platform/settings',async(req,res)=>{
  platformOnly();
  const value=parseSettings(req.body),existing=(await raw.list('settings',PLATFORM)).find(x=>x.id==='platform');
  if(existing)await raw.update('settings',PLATFORM,'platform',{value,updatedAt:new Date().toISOString(),updatedBy:currentUser().email});
  else await raw.add('settings',PLATFORM,{id:'platform',value,updatedAt:new Date().toISOString(),updatedBy:currentUser().email});
  res.json(value);
 });
 app.get('/api/platform/organizations',async(_req,res)=>{
  platformOnly();
  const orgs=(await raw.list('organizations',PLATFORM)).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  res.json(orgs.map(o=>({id:o.id,name:o.name,email:o.email,phone:o.phone,city:o.city,createdAt:o.createdAt,payments:o.payments||[],paidUntil:o.paidUntil,trialEndsAt:o.trialEndsAt,...subscriptionState(o)})));
 });
 // Approving extends the paid period by the chosen number of months from today or the current end date.
 app.post('/api/platform/organizations/:id/payments/:paymentId/:decision',async(req,res)=>{
  platformOnly();
  const decision=String(req.params.decision);
  if(decision!=='approve'&&decision!=='reject')fail('Choose approve or reject.',404);
  const org=(await raw.list('organizations',PLATFORM)).find(o=>o.id===String(req.params.id));
  if(!org)fail('Workspace not found.',404);
  const payment=(org.payments||[]).find((p:Data)=>p.id===String(req.params.paymentId));
  if(!payment)fail('Payment not found.',404);
  if(payment.status!=='pending')fail('This payment has already been decided.',409);
  const at=new Date().toISOString(),by=currentUser().email,changes:Record<string,unknown>={};
  let decided:Data;
  if(decision==='approve'){
   const months=req.body?.months;
   if(!Number.isInteger(months)||months<1||months>24)fail('Choose 1–24 months.');
   const from=Math.max(Date.now(),org.paidUntil?Date.parse(org.paidUntil):0);
   changes.paidUntil=addMonths(from,months);changes.planId=payment.planId;changes.planName=payment.planName;
   decided={...payment,status:'approved',months,decidedAt:at,decidedBy:by};
  }else{
   decided={...payment,status:'rejected',note:text(req.body?.note,'Reason',2,200),decidedAt:at,decidedBy:by};
  }
  changes.payments=(org.payments||[]).map((p:Data)=>p.id===payment.id?decided:p);
  const updated=await raw.update('organizations',PLATFORM,org.id,changes);
  res.json({...updated,...subscriptionState(updated!)});
 });

 // Starter list: published from the platform owner's own active medicines (no quantities).
 app.get('/api/platform/starter-medicines',async(_req,res)=>{platformOnly();const doc=(await raw.list('starter',PLATFORM)).find(x=>x.id==='medicines');res.json({count:doc?.items?.length||0,updatedAt:doc?.updatedAt||null});});
 app.post('/api/platform/starter-medicines/from-my-stock',async(_req,res)=>{
  platformOnly();
  const items=(await raw.list('medicines',defaultTenant)).filter(m=>m.active).map(m=>({name:m.name,strength:m.strength||'',form:m.form,price:m.price,discount:m.discount||0,barcode:m.barcode||'',reorderLevel:m.reorderLevel||0}));
  if(!items.length)fail('Your pharmacy stock is empty. Add or import medicines first.');
  const value={items,updatedAt:new Date().toISOString(),updatedBy:currentUser().email};
  if((await raw.list('starter',PLATFORM)).some(x=>x.id==='medicines'))await raw.update('starter',PLATFORM,'medicines',value);
  else await raw.add('starter',PLATFORM,{id:'medicines',...value});
  res.json({count:items.length,updatedAt:value.updatedAt});
 });
 app.delete('/api/platform/starter-medicines',async(_req,res)=>{platformOnly();await raw.remove('starter',PLATFORM,'medicines');res.json({count:0,updatedAt:null});});

 return {orgOf,summary};
}
