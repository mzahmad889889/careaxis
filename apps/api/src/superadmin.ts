import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Store, Data } from './store.js';
import { PLATFORM, choosePlan, planOf, platformSettings, parseSettings, subscriptionState, addMonths, BUILT_IN_COUNT, text } from './platform.js';
import { publicUser, hashPassword, validPassword } from './users.js';

// Super admin console: one platform-wide account that manages every clinic workspace, its users,
// subscriptions, plans and the starter medicine list. It signs in on its own page with the server
// owner's email and password (ADMIN_EMAIL / ADMIN_PASSWORD) plus a 6-digit code from an authenticator
// app (TOTP, RFC 6238). It has its own short session, cookie and API path; clinic sessions never
// reach these routes and this session never reaches clinic data routes.

function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const SESSION_MS=2*3_600_000,PENDING_MS=5*60_000,LOCK_MS=15*60_000,MAX_FAILS=5,COOKIE='careaxis_sa',COOKIE_PATH='/api/superadmin';

// --- TOTP -----------------------------------------------------------------------------------------
const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf:Buffer){let bits=0,value=0,out='';for(const b of buf){value=(value<<8)|b;bits+=8;while(bits>=5){out+=B32[(value>>>(bits-5))&31];bits-=5;}}if(bits>0)out+=B32[(value<<(5-bits))&31];return out;}
function unbase32(s:string){let bits=0,value=0;const out:number[]=[];for(const c of s.replace(/=+$/,'').toUpperCase()){const i=B32.indexOf(c);if(i<0)continue;value=(value<<5)|i;bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
/** The 6-digit code for a 30-second step (step 0 = now). */
export function totp(secret:string,at=Date.now(),offset=0){
 const counter=Math.floor(at/30_000)+offset,msg=Buffer.alloc(8);msg.writeBigUInt64BE(BigInt(counter));
 const h=createHmac('sha1',unbase32(secret)).update(msg).digest(),o=h[h.length-1]&15;
 return String((h.readUInt32BE(o)&0x7fffffff)%1_000_000).padStart(6,'0');
}
/** Returns the matched time step (allowing one step of clock drift either way), or null. */
function matchCode(secret:string,code:unknown){
 if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
 const now=Date.now(),base=Math.floor(now/30_000);
 for(const off of [0,-1,1])if(timingSafeEqual(Buffer.from(totp(secret,now,off)),Buffer.from(code)))return base+off;
 return null;
}

type Options={
 raw:Store;defaultTenant:string;defaultName:string;ownerEmail:string;
 verifyOwner:(email:string,password:string)=>boolean;
 revokeUser:(userId:string)=>void;revokeTenant:(tenant:string)=>void;
 resetTwoFactor?:boolean;
};

export function registerSuperAdmin(app:Express,o:Options){
 const {raw}=o;
 const sessions=new Map<string,{expiry:number}>(),pending=new Map<string,{expiry:number;setupSecret?:string}>(),fails=new Map<string,{count:number;until:number}>();
 const twoFactor=async()=>(await raw.list('superadmin',PLATFORM)).find(x=>x.id==='totp')||null;
 // Recovery: SUPERADMIN_RESET_2FA=true on start-up removes the authenticator so it can be set up again.
 if(o.resetTwoFactor)raw.remove('superadmin',PLATFORM,'totp').catch(()=>{});
 const throttle=(req:Request)=>{const ip=req.ip||'local',now=Date.now();let b=fails.get(ip);if(!b||b.until<now)b={count:0,until:now+LOCK_MS};fails.set(ip,b);if(b.count>=MAX_FAILS)fail('Too many attempts. Try again in 15 minutes.',429);return b;};
 const tokenOf=(req:Request)=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||'';
 const r=express.Router();

 // Step 1: email and password. Returns a short-lived token for step 2 (and a new secret on first use).
 r.post('/login',async(req,res)=>{
  const bucket=throttle(req);
  const {email,password}=req.body||{};
  if(typeof email!=='string'||typeof password!=='string'||password.length>256||!o.verifyOwner(email.trim(),password)){bucket.count++;fail('Incorrect email or password.',401);}
  const token=randomBytes(32).toString('hex'),existing=await twoFactor();
  for(const [k,v] of pending)if(v.expiry<Date.now())pending.delete(k);
  if(existing){pending.set(token,{expiry:Date.now()+PENDING_MS});res.json({next:'code',token});return;}
  const secret=base32(randomBytes(20));
  pending.set(token,{expiry:Date.now()+PENDING_MS,setupSecret:secret});
  res.json({next:'setup',token,secret,otpauth:`otpauth://totp/CareAxis:${encodeURIComponent(o.ownerEmail)}?secret=${secret}&issuer=CareAxis&digits=6&period=30`});
 });
 // Step 2: the authenticator code. On first use it also saves the authenticator.
 r.post('/verify',async(req,res)=>{
  const bucket=throttle(req);
  const p=pending.get(String(req.body?.token||''));
  if(!p||p.expiry<Date.now())fail('Your sign-in expired. Start again.',401);
  const record=await twoFactor();
  // A setup started before another one finished cannot replace the saved authenticator.
  if(p.setupSecret&&record){pending.delete(String(req.body.token));fail('Your sign-in expired. Start again.',401);}
  const secret=p.setupSecret||record?.secret;
  const step=secret?matchCode(secret,req.body?.code):null;
  if(step===null||(!p.setupSecret&&record&&record.lastStep!=null&&step<=record.lastStep)){bucket.count++;fail('That code is not correct. Check the time on your phone and try the newest code.',401);}
  pending.delete(String(req.body.token));
  const at=new Date().toISOString();
  if(p.setupSecret)await raw.add('superadmin',PLATFORM,{id:'totp',secret,lastStep:step,enabledAt:at});
  else await raw.update('superadmin',PLATFORM,'totp',{lastStep:step});
  fails.delete(req.ip||'local');
  const token=randomBytes(32).toString('hex');sessions.set(token,{expiry:Date.now()+SESSION_MS});
  res.cookie(COOKIE,token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',maxAge:SESSION_MS,path:COOKIE_PATH}).json({ok:true});
 });

 // Everything below needs a super admin session.
 r.use((req:Request,res:Response,next:NextFunction)=>{
  const s=sessions.get(tokenOf(req));
  if(!s||s.expiry<Date.now()){res.status(401).json({error:'Please sign in to the super admin console.'});return;}
  if(!['GET','HEAD'].includes(req.method)&&req.headers['sec-fetch-site']==='cross-site'){res.status(403).json({error:'Cross-site request rejected.'});return;}
  next();
 });
 r.post('/logout',(req,res)=>{sessions.delete(tokenOf(req));res.clearCookie(COOKIE,{path:COOKIE_PATH}).json({ok:true});});
 r.get('/me',async(_req,res)=>{res.json({email:o.ownerEmail,twoFactor:!!(await twoFactor())});});

 const orgs=async()=>(await raw.list('organizations',PLATFORM)).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
 const findOrg=async(id:string)=>{const org=(await raw.list('organizations',PLATFORM)).find(x=>x.id===id);if(!org)fail('Clinic not found.',404);return org;};
 const tenants=async()=>[{id:o.defaultTenant,name:o.defaultName},...(await orgs()).map(x=>({id:x.id as string,name:x.name as string}))];

 r.get('/overview',async(_req,res)=>{
  const list=await orgs(),all=await Promise.all((await tenants()).map(tn=>raw.list('users',tn.id)));
  const by=(s:string)=>list.filter(x=>subscriptionState(x).status===s).length;
  res.json({clinics:list.length+1,users:all.reduce((n,u)=>n+u.length,0),suspended:list.filter(x=>x.suspended).length,
   trial:by('trial'),active:by('active'),pending:by('pending'),expired:by('expired'),
   pendingPayments:list.reduce((n,x)=>n+(x.payments||[]).filter((p:Data)=>p.status==='pending').length,0)});
 });

 r.get('/clinics',async(_req,res)=>{
  const list=await orgs();
  const counts=await Promise.all([o.defaultTenant,...list.map(x=>x.id)].map(async id=>(await raw.list('users',id)).length));
  res.json([
   {id:o.defaultTenant,name:o.defaultName,main:true,users:counts[0],status:'active',plan:planOf(null)},
   ...list.map((x,i)=>({id:x.id,name:x.name,email:x.email,phone:x.phone,city:x.city,createdAt:x.createdAt,users:counts[i+1],suspended:!!x.suspended,
    payments:x.payments||[],paidUntil:x.paidUntil,trialEndsAt:x.trialEndsAt,planName:x.planName||'',plan:planOf(x),...subscriptionState(x)})),
  ]);
 });
 // The super admin sets a clinic's subscription by hand:
 //  active    – paid for `days` (default 30) from today; a later date already paid for is kept;
 //  trial     – free trial for `days` (default 14) from today; any paid period is cleared;
 //  suspended – the subscription counts as expired: the clinic signs in read-only and is asked to pay its dues.
 // Data is always kept. Approving a payment later also lifts a suspension.
 const STATUS_DAYS:Record<string,number>={active:30,trial:14};
 r.post('/clinics/:id/status',async(req,res)=>{
  const org=await findOrg(String(req.params.id)),b=req.body&&typeof req.body==='object'?req.body:{},status=b.status;
  const now=Date.now(),at=new Date(now).toISOString();
  let changes:Record<string,unknown>,days:number|null=null,reason='';
  if(status==='suspended'){reason=text(b.reason,'Reason',0,200);changes={suspended:true,suspendReason:reason,suspendedAt:at};}
  else if(status==='active'||status==='trial'){
   days=b.days===undefined?STATUS_DAYS[status]:b.days;
   if(!Number.isInteger(days)||days!<1||days!>366)fail('Days must be a whole number from 1 to 366.');
   const until=new Date(now+days!*86_400_000).toISOString();
   changes=status==='active'?{paidUntil:org.paidUntil&&Date.parse(org.paidUntil)>Date.parse(until)?org.paidUntil:until}:{trialEndsAt:until,paidUntil:null};
   Object.assign(changes,{suspended:false,suspendReason:'',...(org.suspended?{unsuspendedAt:at}:{})});
  }else fail('Choose a status: active, trial or suspended.');
  changes.statusHistory=[...(org.statusHistory||[]),{status,days,reason,at,by:'super admin'}];
  const updated=await raw.update('organizations',PLATFORM,org.id,changes);
  res.json({...updated,...subscriptionState(updated!)});
 });
 // Moves a clinic to another plan. Its trial, paid period and records stay as they are.
 r.post('/clinics/:id/plan',async(req,res)=>{
  const org=await findOrg(String(req.params.id)),plan=choosePlan(req.body,await platformSettings(raw));
  const updated=await raw.update('organizations',PLATFORM,org.id,{...plan,planHistory:[...(org.planHistory||[]),{...plan,at:new Date().toISOString(),by:'super admin'}]});
  res.json({...updated,plan:planOf(updated!),...subscriptionState(updated!)});
 });
 // Approving extends the paid period by the chosen number of months from today or the current end date.
 r.post('/clinics/:id/payments/:paymentId/:decision',async(req,res)=>{
  const decision=String(req.params.decision);
  if(decision!=='approve'&&decision!=='reject')fail('Choose approve or reject.',404);
  const org=await findOrg(String(req.params.id));
  const payment=(org.payments||[]).find((p:Data)=>p.id===String(req.params.paymentId));
  if(!payment)fail('Payment not found.',404);
  if(payment.status!=='pending')fail('This payment has already been decided.',409);
  const at=new Date().toISOString(),by='super admin',changes:Record<string,unknown>={};
  let decided:Data;
  if(decision==='approve'){
   const months=req.body?.months;
   if(!Number.isInteger(months)||months<1||months>24)fail('Choose 1–24 months.');
   changes.paidUntil=addMonths(Math.max(Date.now(),org.paidUntil?Date.parse(org.paidUntil):0),months);for(const k of ['planId','planName','planPrice','modules','branches'])if(payment[k]!==undefined)changes[k]=payment[k];
   if(org.suspended)Object.assign(changes,{suspended:false,suspendReason:'',unsuspendedAt:at});
   decided={...payment,status:'approved',months,decidedAt:at,decidedBy:by};
  }else decided={...payment,status:'rejected',note:text(req.body?.note,'Reason',2,200),decidedAt:at,decidedBy:by};
  changes.payments=(org.payments||[]).map((p:Data)=>p.id===payment.id?decided:p);
  const updated=await raw.update('organizations',PLATFORM,org.id,changes);
  res.json({...updated,...subscriptionState(updated!)});
 });

 // Every user of every clinic (never password hashes).
 r.get('/users',async(_req,res)=>{
  const list=await tenants(),out:Data[]=[];
  for(const tn of list)for(const u of await raw.list('users',tn.id))out.push({...publicUser(u),tenant:tn.id,clinic:tn.name});
  res.json(out.sort((a,b)=>String(a.clinic).localeCompare(String(b.clinic))||String(a.name).localeCompare(String(b.name))));
 });
 const findUser=async(tenant:string,id:string)=>{
  if(!(await tenants()).some(t=>t.id===tenant))fail('Clinic not found.',404);
  const u=(await raw.list('users',tenant)).find(x=>x.id===id);if(!u)fail('User not found.',404);return u;
 };
 r.patch('/users/:tenant/:id',async(req,res)=>{
  const u=await findUser(String(req.params.tenant),String(req.params.id));
  if(typeof req.body?.active!=='boolean'||Object.keys(req.body).length!==1)fail('Send active: true or false.');
  const updated=await raw.update('users',String(req.params.tenant),u.id,{active:req.body.active,updatedAt:new Date().toISOString(),updatedBy:'super admin'});
  if(!req.body.active)o.revokeUser(u.id);
  res.json(publicUser(updated!));
 });
 r.post('/users/:tenant/:id/password',async(req,res)=>{
  const u=await findUser(String(req.params.tenant),String(req.params.id));
  await raw.update('users',String(req.params.tenant),u.id,{passwordHash:hashPassword(validPassword(req.body?.password)),updatedAt:new Date().toISOString(),updatedBy:'super admin'});
  o.revokeUser(u.id);res.json({ok:true});
 });

 // Plans, trial length, payment instructions and sign-up switch.
 r.get('/settings',async(_req,res)=>{res.json(await platformSettings(raw));});
 r.put('/settings',async(req,res)=>{
  const value=parseSettings(req.body),existing=(await raw.list('settings',PLATFORM)).find(x=>x.id==='platform');
  if(existing)await raw.update('settings',PLATFORM,'platform',{value,updatedAt:new Date().toISOString(),updatedBy:'super admin'});
  else await raw.add('settings',PLATFORM,{id:'platform',value,updatedAt:new Date().toISOString(),updatedBy:'super admin'});
  res.json(value);
 });

 // Starter medicine list: the built-in list unless replaced with the main workspace's medicines.
 const starterDoc=async()=>(await raw.list('starter',PLATFORM)).find(x=>x.id==='medicines');
 r.get('/starter',async(_req,res)=>{const d=await starterDoc();res.json(d?{source:'custom',count:d.items.length,updatedAt:d.updatedAt}:{source:'built-in',count:BUILT_IN_COUNT,updatedAt:null});});
 r.post('/starter/from-main-stock',async(_req,res)=>{
  const items=(await raw.list('medicines',o.defaultTenant)).filter(m=>m.active).map(m=>({name:m.name,strength:m.strength||'',form:m.form,price:m.price,discount:m.discount||0,barcode:m.barcode||'',reorderLevel:m.reorderLevel||0}));
  if(!items.length)fail('The main workspace pharmacy has no active medicines.');
  const value={items,updatedAt:new Date().toISOString(),updatedBy:'super admin'};
  if(await starterDoc())await raw.update('starter',PLATFORM,'medicines',value);else await raw.add('starter',PLATFORM,{id:'medicines',...value});
  res.json({source:'custom',count:items.length,updatedAt:value.updatedAt});
 });
 r.delete('/starter',async(_req,res)=>{await raw.remove('starter',PLATFORM,'medicines');res.json({source:'built-in',count:BUILT_IN_COUNT,updatedAt:null});});

 r.use((_req,res)=>{res.status(404).json({error:'Not found.'});});
 app.use('/api/superadmin',r);
}
