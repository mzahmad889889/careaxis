import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { currentBranch, currentUser, MAIN_BRANCH, type Role } from './access.js';

// In-app notifications, one record per recipient. Messages are stored as a type plus parameters so
// the web app shows them in the user's language. Sending is best effort: a failed notification never
// undoes or fails the action that caused it.
export type NotificationType='patient.assigned'|'results.review'|'results.verified'|'suggestion.tests'|'suggestion.medicines'|'stock.low';
type Message={type:NotificationType;params:Record<string,string|number>;patientId?:string;orderId?:string;medicineId?:string;branchId?:string};
export type Notifier={
 toDoctorOf(doctorId:string|null|undefined,message:Message):Promise<void>;
 toRole(role:Role,message:Message):Promise<void>;
};
const KEEP=50,STORE=200;

export function createNotifier(store:Store,tenant:string):Notifier{
 const send=async(recipients:Data[],message:Message)=>{
  try{
   const at=new Date().toISOString();
   for(const user of recipients)await store.add('notifications',tenant,{id:randomUUID(),userId:user.id,...message,read:false,createdAt:at});
  }catch{/* best effort */}
 };
 const activeUsers=async()=>{try{return (await store.list('users',tenant)).filter(u=>u.active);}catch{return [];}};
 return {
  async toDoctorOf(doctorId,message){if(!doctorId)return;await send((await activeUsers()).filter(u=>u.role==='doctor'&&u.doctorId===doctorId),message);},
  // Only people who work in the branch it happened in.
  async toRole(role,message){const branch=currentBranch();await send((await activeUsers()).filter(u=>u.role===role&&(u.branchIds||[MAIN_BRANCH]).includes(branch)),branch===MAIN_BRANCH?message:{...message,branchId:branch});},
 };
}

export function registerNotifications(app:Express,store:Store,tenant:string){
 const mine=async()=>{const id=currentUser().id;return (await store.list('notifications',tenant)).filter(n=>n.userId===id).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));};
 app.get('/api/notifications',async(_req,res)=>{
  const all=await mine();
  // Older notifications beyond the newest STORE per user are removed so polling stays cheap.
  for(const old of all.slice(STORE))await store.remove('notifications',tenant,old.id);
  const kept=all.slice(0,STORE);
  res.json({unread:kept.filter(n=>!n.read).length,items:kept.slice(0,KEEP)});
 });
 // Marks the listed notifications (or all when no ids are sent) as read. Only the user's own.
 app.post('/api/notifications/read',async(req,res)=>{
  const ids=req.body?.ids;
  if(ids!==undefined&&(!Array.isArray(ids)||ids.length>100||ids.some((x:unknown)=>typeof x!=='string')))throw Object.assign(new Error('Send up to 100 notification ids, or none to mark all as read.'),{status:400});
  const wanted=ids?new Set<string>(ids):null;
  for(const n of await mine())if(!n.read&&(!wanted||wanted.has(n.id)))await store.update('notifications',tenant,n.id,{read:true,readAt:new Date().toISOString()});
  res.json({ok:true});
 });
}
