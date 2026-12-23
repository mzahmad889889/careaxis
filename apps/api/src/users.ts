import type { Express } from 'express';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Store, Data } from './store.js';
import { ROLES, ROLE_LABELS, currentActor, currentTenant, type Role, type SessionUser } from './access.js';
import { claimEmail } from './platform.js';
import { parseBranchIds } from './branches.js';

// Staff accounts stored per organization. The owner account from server settings (ADMIN_EMAIL /
// ADMIN_PASSWORD) is not stored here and always keeps full access.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,PHONE=/^\+?[0-9]{10,15}$/;

export function hashPassword(password:string){const salt=randomBytes(16);return `scrypt$${salt.toString('base64')}$${scryptSync(password,salt,64).toString('base64')}`;}
export function verifyPassword(password:string,stored:string){
 const [kind,salt,hash]=String(stored).split('$');
 if(kind!=='scrypt'||!salt||!hash)return false;
 const expected=Buffer.from(hash,'base64'),actual=scryptSync(password,Buffer.from(salt,'base64'),64);
 return expected.length===actual.length&&timingSafeEqual(expected,actual);
}
export function validPassword(v:unknown){
 if(typeof v!=='string'||v.length<10||v.length>128)fail('Password must be 10–128 characters.');
 if(!/[A-Za-z]/.test(v)||!/[0-9]/.test(v))fail('Password must include letters and numbers.');
 return v;
}
const text=(v:unknown,label:string,min:number,max:number)=>{if((v===undefined||v===null||v==='')&&min===0)return '';if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);return v.trim().replace(/\s+/g,' ');};
const role=(v:unknown)=>{if(!ROLES.includes(v as Role))fail(`Choose a role: ${ROLES.map(r=>ROLE_LABELS[r]).join(', ')}.`);return v as Role;};
const phone=(v:unknown)=>{const p=text(v,'Phone',0,15);if(p&&!PHONE.test(p))fail('Phone must be 10–15 digits, optionally starting with +.');return p;};
export const publicUser=({passwordHash,...u}:Data)=>({...u,roleLabel:ROLE_LABELS[u.role as Role]});
export const sessionUserOf=(u:Data,tenant:string):SessionUser=>({id:u.id,name:u.name,email:u.email,role:u.role,doctorId:u.doctorId??null,owner:false,tenant,...(u.branchIds?.length?{branchIds:u.branchIds}:{})});

export function registerUsers(app:Express,store:Store,tenant:string,ownerEmail:string,revokeSessions:(userId:string)=>void,emailInUse:(email:string)=>Promise<boolean>){
 const users=()=>store.list('users',tenant);
 // Emails are unique across all workspaces (the email index), plus older accounts in this workspace.
 const emailTaken=async(email:string,exceptId?:string)=>email===ownerEmail.toLowerCase()||await emailInUse(email)||(await users()).some(u=>u.email===email&&u.id!==exceptId);
 const ensureDoctor=async(name:string,specialty:string,phoneNumber:string)=>{
  const at=new Date().toISOString();
  return (await store.add('doctors',tenant,{id:randomUUID(),name,specialty,phone:phoneNumber,active:true,createdAt:at,updatedAt:at,updatedBy:currentActor()})).id as string;
 };

 app.get('/api/users',async(_req,res)=>{res.json((await users()).sort((a,b)=>String(a.name).localeCompare(String(b.name))).map(publicUser));});

 app.post('/api/users',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(b).filter(k=>!['name','email','role','password','phone','specialty','branchIds'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const name=text(b.name,'Name',2,100),r=role(b.role),password=validPassword(b.password),phoneNumber=phone(b.phone),specialty=text(b.specialty,'Specialty',0,60);
  const branchIds=b.branchIds===undefined?undefined:await parseBranchIds(store,tenant,b.branchIds);
  const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
  if(!EMAIL.test(email)||email.length>120)fail('Enter a valid email address.');
  if(await emailTaken(email))fail('Another account already uses this email.',409);
  const userId=randomUUID();
  await claimEmail(store,email,currentTenant(),userId);
  const doctorId=r==='doctor'?await ensureDoctor(name,specialty,phoneNumber):null;
  const at=new Date().toISOString();
  const user=await store.add('users',tenant,{id:userId,name,email,role:r,phone:phoneNumber,doctorId,active:true,...(branchIds?{branchIds}:{}),passwordHash:hashPassword(password),createdAt:at,createdBy:currentActor(),updatedAt:at});
  res.status(201).json(publicUser(user));
 });

 // Role, status, branch or password changes end the user's open sessions so new permissions apply at once.
 app.patch('/api/users/:id',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const keys=Object.keys(b);
  if(!keys.length)fail('Send at least one field to change.');
  const unknown=keys.filter(k=>!['name','role','active','phone','branchIds'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const user=(await users()).find(u=>u.id===String(req.params.id));
  if(!user)fail('User not found.',404);
  if(user.accountOwner&&(('role' in b&&b.role!=='admin')||b.active===false))fail('The account owner who created this workspace stays an active administrator.');
  const changes:Record<string,unknown>={};
  if('name' in b)changes.name=text(b.name,'Name',2,100);
  if('phone' in b)changes.phone=phone(b.phone);
  if('role' in b)changes.role=role(b.role);
  if('active' in b){if(typeof b.active!=='boolean')fail('Active must be true or false.');changes.active=b.active;}
  if('branchIds' in b)changes.branchIds=await parseBranchIds(store,tenant,b.branchIds);
  const nextRole=(changes.role??user.role) as Role,nextName=(changes.name??user.name) as string;
  if(nextRole==='doctor'&&!user.doctorId)changes.doctorId=await ensureDoctor(nextName,'',(changes.phone??user.phone) as string);
  if(user.doctorId&&'name' in changes)await store.update('doctors',tenant,user.doctorId,{name:nextName,updatedAt:new Date().toISOString(),updatedBy:currentActor()});
  const updated=await store.update('users',tenant,user.id,{...changes,updatedAt:new Date().toISOString(),updatedBy:currentActor()});
  if('role' in changes||'active' in changes||'branchIds' in changes)revokeSessions(user.id);
  res.json(publicUser(updated!));
 });

 app.post('/api/users/:id/password',async(req,res)=>{
  const password=validPassword(req.body?.password);
  const user=(await users()).find(u=>u.id===String(req.params.id));
  if(!user)fail('User not found.',404);
  await store.update('users',tenant,user.id,{passwordHash:hashPassword(password),updatedAt:new Date().toISOString(),updatedBy:currentActor()});
  revokeSessions(user.id);
  res.json({ok:true});
 });
}
