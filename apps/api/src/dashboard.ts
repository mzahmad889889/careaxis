import type { Express } from 'express';
import type { Store, Data } from './store.js';
import { can, currentUser } from './access.js';
import { toPaisa, toRupees } from './pharmacy.js';

// Overview charts for a date range (default: the last 14 days). Each section is built only for roles
// allowed to see that data; doctors see only their own patients and their orders. Short ranges are
// shown by day, longer ones by week (up to about six months) or by month.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const STAGES=['Ordered','Collected','Processing','Review','Verified'],DAY=86_400_000,DATE=/^\d{4}-\d{2}-\d{2}$/;
const iso=(ms:number)=>new Date(ms).toISOString().slice(0,10);
const validDate=(v:unknown,label:string)=>{if(typeof v!=='string'||!DATE.test(v)||iso(Date.parse(v+'T00:00:00Z'))!==v)fail(`${label} must be a date in the form YYYY-MM-DD.`);return v;};

export function registerDashboard(app:Express,store:Store,tenant:string,doctorPatientIds:()=>Promise<Set<string>|null>){
 app.get('/api/dashboard',async(req,res)=>{
  const u=currentUser();
  const tz=req.query.tzOffset===undefined?0:Number(req.query.tzOffset);
  if(!Number.isInteger(tz)||tz<-840||tz>840)fail('tzOffset must be minutes between -840 and 840.');
  const localDay=(at:string)=>new Date(Date.parse(at)-tz*60_000).toISOString().slice(0,10);
  const today=localDay(new Date().toISOString());
  const to=req.query.to===undefined?today:validDate(req.query.to,'To');
  const from=req.query.from===undefined?iso(Date.parse(to+'T00:00:00Z')-13*DAY):validDate(req.query.from,'From');
  const span=(Date.parse(to)-Date.parse(from))/DAY+1;
  if(span<1||span>366)fail('Choose a range of up to one year, with the start before the end.');
  const unit=span<=31?'day':span<=186?'week':'month';
  // Buckets cover the range exactly; the first and last week or month may be partial.
  const buckets:{key:string;from:string;to:string}[]=[];
  for(let start=Date.parse(from+'T00:00:00Z');start<=Date.parse(to+'T00:00:00Z');){
   const s=new Date(start);
   const end=unit==='day'?start:unit==='week'?start+6*DAY:Date.UTC(s.getUTCFullYear(),s.getUTCMonth()+1,1)-DAY;
   const last=Math.min(end,Date.parse(to+'T00:00:00Z'));
   buckets.push({key:iso(start),from:iso(start),to:iso(last)});start=last+DAY;
  }
  const bucketOf=(d:string)=>d<from||d>to?-1:buckets.findIndex(b=>d>=b.from&&d<=b.to);
  const inRange=(d:string)=>d>=from&&d<=to;
  const mine=await doctorPatientIds(),out:Data={id:'dashboard',range:{from,to,unit},buckets};
  const zero=()=>buckets.map(()=>0);

  if(can(u,'patients.view')){
   const reg=zero();
   for(const p of await store.list('patients',tenant))if(!p.archived&&(!mine||mine.has(p.id))){const i=bucketOf(localDay(p.createdAt));if(i>=0)reg[i]++;}
   out.registrations=buckets.map((b,i)=>({key:b.key,count:reg[i]}));
  }
  if(can(u,'orders.view')){
   const orders=(await store.list('orders',tenant)).filter(o=>(!mine||mine.has(o.patientId))&&inRange(localDay(o.createdAt)));
   out.orderStages=STAGES.map(s=>({stage:s,count:orders.filter(o=>o.status===s).length}));
  }
  if(can(u,'accounting.view')){
   const net=(s:Data)=>toPaisa(s.total)-toPaisa(s.discount||0);
   const sources:[string,Data[]][]=[
    ['Lab',await store.list('orders',tenant)],['Pharmacy',await store.list('pharmacySales',tenant)],
    ['Doctor fees',(await store.list('visits',tenant)).filter(v=>v.status==='Recorded')],['Dental',await store.list('dentalBills',tenant)],['Other charges',await store.list('charges',tenant)]];
   const billed=zero(),received=zero(),bySource:Record<string,number>={};
   for(const [name,list] of sources){bySource[name]=0;for(const s of list){const i=bucketOf(localDay(s.createdAt));if(i>=0){billed[i]+=net(s);bySource[name]+=net(s);}}}
   for(const p of await store.list('payments',tenant))if(p.status==='Recorded'){const i=bucketOf(localDay(p.at));if(i>=0)received[i]+=toPaisa(p.amount);}
   out.money=buckets.map((b,i)=>({key:b.key,billed:toRupees(billed[i]),received:toRupees(received[i])}));
   out.incomeBySource=Object.entries(bySource).map(([source,v])=>({source,amount:toRupees(v)}));
  }
  if(can(u,'sales.view')){
   const sold=new Map<string,{name:string;quantity:number;amount:number}>();
   for(const s of await store.list('pharmacySales',tenant))if(inRange(localDay(s.createdAt)))for(const i of s.items||[]){
    const row=sold.get(i.medicineId)||{name:[i.name,i.strength].filter(Boolean).join(' '),quantity:0,amount:0};
    row.quantity+=i.quantity;row.amount+=toPaisa(i.lineTotal);sold.set(i.medicineId,row);
   }
   out.topMedicines=[...sold.values()].sort((a,b)=>b.quantity-a.quantity||b.amount-a.amount).slice(0,5).map(r=>({...r,amount:toRupees(r.amount)}));
  }
  res.json(out);
 });
}
