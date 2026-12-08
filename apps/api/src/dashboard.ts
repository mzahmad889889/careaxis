import type { Express } from 'express';
import type { Store, Data } from './store.js';
import { can, currentUser } from './access.js';
import { toPaisa, toRupees } from './pharmacy.js';

// Overview charts. Each section is built only for roles allowed to see that data; doctors see
// only their own patients and their orders.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const DAYS=14,STAGES=['Ordered','Collected','Processing','Review','Verified'];

export function registerDashboard(app:Express,store:Store,tenant:string,doctorPatientIds:()=>Promise<Set<string>|null>){
 app.get('/api/dashboard',async(req,res)=>{
  const u=currentUser();
  const tz=req.query.tzOffset===undefined?0:Number(req.query.tzOffset);
  if(!Number.isInteger(tz)||tz<-840||tz>840)fail('tzOffset must be minutes between -840 and 840.');
  const localDay=(iso:string)=>new Date(Date.parse(iso)-tz*60_000).toISOString().slice(0,10);
  const today=localDay(new Date().toISOString()),month=today.slice(0,7);
  const days=Array.from({length:DAYS},(_,i)=>new Date(Date.parse(today+'T00:00:00Z')-(DAYS-1-i)*86_400_000).toISOString().slice(0,10));
  const inDays=new Set(days),perDay=()=>Object.fromEntries(days.map(d=>[d,0])) as Record<string,number>;
  const mine=await doctorPatientIds(),out:Data={id:'dashboard',days};

  if(can(u,'patients.view')){
   const reg=perDay();
   for(const p of await store.list('patients',tenant))if(!p.archived&&(!mine||mine.has(p.id))){const d=localDay(p.createdAt);if(inDays.has(d))reg[d]++;}
   out.registrations=days.map(d=>({day:d,count:reg[d]}));
  }
  if(can(u,'orders.view')){
   const orders=(await store.list('orders',tenant)).filter(o=>!mine||mine.has(o.patientId));
   out.orderStages=STAGES.map(s=>({stage:s,count:orders.filter(o=>o.status===s).length}));
  }
  if(can(u,'accounting.view')){
   const net=(s:Data)=>toPaisa(s.total)-toPaisa(s.discount||0);
   const sources:[string,Data[]][]=[
    ['Lab',await store.list('orders',tenant)],['Pharmacy',await store.list('pharmacySales',tenant)],
    ['Doctor fees',(await store.list('visits',tenant)).filter(v=>v.status==='Recorded')],['Dental',await store.list('dentalBills',tenant)],['Other charges',await store.list('charges',tenant)]];
   const billed=perDay(),received=perDay(),bySource:Record<string,number>={};
   for(const [name,list] of sources){bySource[name]=0;for(const s of list){const d=localDay(s.createdAt);if(inDays.has(d))billed[d]+=net(s);if(d.startsWith(month))bySource[name]+=net(s);}}
   for(const p of await store.list('payments',tenant))if(p.status==='Recorded'){const d=localDay(p.at);if(inDays.has(d))received[d]+=toPaisa(p.amount);}
   out.money=days.map(d=>({day:d,billed:toRupees(billed[d]),received:toRupees(received[d])}));
   out.incomeBySource=Object.entries(bySource).map(([source,v])=>({source,amount:toRupees(v)}));
  }
  if(can(u,'sales.view')){
   const sold=new Map<string,{name:string;quantity:number;amount:number}>();
   for(const s of await store.list('pharmacySales',tenant))if(localDay(s.createdAt).startsWith(month))for(const i of s.items||[]){
    const k=i.medicineId,row=sold.get(k)||{name:[i.name,i.strength].filter(Boolean).join(' '),quantity:0,amount:0};
    row.quantity+=i.quantity;row.amount+=toPaisa(i.lineTotal);sold.set(k,row);
   }
   out.topMedicines=[...sold.values()].sort((a,b)=>b.quantity-a.quantity||b.amount-a.amount).slice(0,5).map(r=>({...r,amount:toRupees(r.amount)}));
  }
  res.json(out);
 });
}
