import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { ALL_BRANCHES, currentBranch } from './access.js';
import { branchList, branchOf, stockLines } from './branches.js';
import { toPaisa, toRupees, sellPriceOf, DEFAULT_MARKUP } from './pharmacy.js';

// Basic accounting: income from lab orders and pharmacy sales, payments received against them,
// and expenses. Records are never deleted; mistakes are voided with a reason.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
export const PAYMENT_METHODS=['Cash','Card','Bank transfer','Mobile wallet','Other'];
export const EXPENSE_CATEGORIES=['Rent','Salaries','Supplies','Utilities','Maintenance','Marketing','Other'];
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const amountOf=(v:unknown)=>{
 if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>10_000_000||Math.abs(v*100-Math.round(v*100))>1e-6)fail('Amount must be more than 0 and at most 10,000,000, with at most 2 decimals.');
 return v;
};
const choice=(v:unknown,list:string[],label:string)=>{if(typeof v!=='string'||!list.includes(v))fail(`Choose a ${label}: ${list.join(', ')}.`);return v;};
const note=(v:unknown,label:string,min:number,max:number)=>{
 if(min===0&&(v===undefined||v===null||v===''))return '';
 if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);
 return v.trim();
};
const validDate=(v:unknown,label:string)=>{
 if(typeof v!=='string'||!DATE.test(v)||Number.isNaN(Date.parse(v+'T00:00:00Z'))||new Date(v+'T00:00:00Z').toISOString().slice(0,10)!==v)fail(`${label} must be a date in the form YYYY-MM-DD.`);
 return v;
};

export function registerAccounting(app:Express,store:Store,tenant:string,actorOf:()=>string){
 const sources=async()=>({orders:await store.list('orders',tenant),sales:await store.list('pharmacySales',tenant),visits:(await store.list('visits',tenant)).filter(v=>v.status==='Recorded'),charges:await store.list('charges',tenant),dental:await store.list('dentalBills',tenant)});
 const payments=async()=>store.list('payments',tenant);
 // A bill discount (doctor fee or lab bill) lowers what is billed and due; the original total is kept.
 const net=(s:Data)=>toPaisa(s.total)-toPaisa(s.discount||0);
 const paidPaisa=(list:Data[],type:string,id:string)=>list.filter(p=>p.status==='Recorded'&&p.sourceType===type&&p.sourceId===id).reduce((s,p)=>s+toPaisa(p.amount),0);

 app.get('/api/payments',async(_req,res)=>{const actor=actorOf();res.json((await payments()).sort((a,b)=>String(b.at).localeCompare(String(a.at))));});

 // Checks the amount due when the payment is recorded. Two payments entered at the same instant
 // for the same bill could together exceed it; void one if that happens.
 app.post('/api/payments',async(req,res)=>{const actor=actorOf();
  const b=req.body||{};
  const sourceType=choice(b.sourceType,['order','sale','visit','charge','dental'],'bill type');
  const amount=amountOf(b.amount),method=choice(b.method,PAYMENT_METHODS,'payment method'),memo=note(b.note,'Note',0,200);
  const {orders,sales,visits,charges,dental}=await sources();
  const source=(sourceType==='order'?orders:sourceType==='visit'?visits:sourceType==='charge'?charges:sourceType==='dental'?dental:sales).find(s=>s.id===b.sourceId);
  if(!source)fail('Bill not found.',404);
  const due=net(source)-paidPaisa(await payments(),sourceType,source.id);
  if(toPaisa(amount)>due)fail(due>0?`Amount is more than the ${toRupees(due).toLocaleString('en-US')} still due.`:'This bill is already fully paid.');
  res.status(201).json(await store.add('payments',tenant,{id:randomUUID(),branchId:branchOf(source),sourceType,sourceId:source.id,sourceNumber:source.number,patientName:source.patientName??null,amount,method,note:memo,status:'Recorded',at:new Date().toISOString(),actor}));
 });

 const voidRoute=(kind:string,label:string)=>app.post(`/api/${kind}/:id/void`,async(req,res)=>{const actor=actorOf();
  const reason=note(req.body?.reason,'Reason',2,200);
  const record=(await store.list(kind,tenant)).find(x=>x.id===String(req.params.id));
  if(!record)fail(`${label} not found.`,404);
  const updated=await store.update(kind,tenant,record.id,{status:'Voided',voidReason:reason,voidedAt:new Date().toISOString(),voidedBy:actor},'Recorded');
  if(!updated)fail(`This ${label.toLowerCase()} is already voided.`,409);
  res.json(updated);
 });
 voidRoute('payments','Payment');

 app.get('/api/expenses',async(_req,res)=>{const actor=actorOf();res.json((await store.list('expenses',tenant)).sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.at).localeCompare(String(a.at))));});
 app.post('/api/expenses',async(req,res)=>{const actor=actorOf();
  const b=req.body||{};
  const expense={date:validDate(b.date,'Date'),category:choice(b.category,EXPENSE_CATEGORIES,'category'),description:note(b.description,'Description',2,200),amount:amountOf(b.amount),method:choice(b.method,PAYMENT_METHODS,'payment method')};
  res.status(201).json(await store.add('expenses',tenant,{id:randomUUID(),...expense,status:'Recorded',at:new Date().toISOString(),actor}));
 });
 voidRoute('expenses','Expense');

 // from/to are calendar dates in the viewer's time zone; tzOffset is the browser's getTimezoneOffset().
 app.get('/api/accounting/summary',async(req,res)=>{const actor=actorOf();
  const from=validDate(req.query.from,'From'),to=validDate(req.query.to,'To');
  const tzOffset=req.query.tzOffset===undefined?0:Number(req.query.tzOffset);
  if(!Number.isInteger(tzOffset)||tzOffset<-840||tzOffset>840)fail('tzOffset must be minutes between -840 and 840.');
  const days=(Date.parse(to)-Date.parse(from))/86_400_000;
  if(days<0||days>366)fail('Choose a range of up to one year, with the start before the end.');
  const localDay=(iso:string)=>new Date(Date.parse(iso)-tzOffset*60_000).toISOString().slice(0,10);
  const inRange=(day:string)=>day>=from&&day<=to;

  const {orders,sales,visits,charges,dental}=await sources(),pays=await payments(),expenses=await store.list('expenses',tenant);
  const daily=new Map<string,{income:number;received:number;expenses:number}>();
  const bump=(day:string,field:'income'|'received'|'expenses',paisa:number)=>{const d=daily.get(day)||{income:0,received:0,expenses:0};d[field]+=paisa;daily.set(day,d);};
  let lab=0,pharmacy=0,doctor=0,services=0,dentalIncome=0,received=0,spent=0;const byMethod:Record<string,number>={},byCategory:Record<string,number>={};
  // Totals of each branch, for an administrator looking at all of them together.
  const perBranch=new Map<string,{income:number;received:number;expenses:number}>();
  const share=(record:Data,field:'income'|'received'|'expenses',paisa:number)=>{const id=branchOf(record),d=perBranch.get(id)||{income:0,received:0,expenses:0};d[field]+=paisa;perBranch.set(id,d);};
  for(const o of orders){const day=localDay(o.createdAt);if(inRange(day)){lab+=net(o);bump(day,'income',net(o));share(o,'income',net(o));}}
  for(const s of sales){const day=localDay(s.createdAt);if(inRange(day)){pharmacy+=toPaisa(s.total);bump(day,'income',toPaisa(s.total));share(s,'income',toPaisa(s.total));}}
  for(const v of visits){const day=localDay(v.createdAt);if(inRange(day)){doctor+=net(v);bump(day,'income',net(v));share(v,'income',net(v));}}
  for(const d of dental){const day=localDay(d.createdAt);if(inRange(day)){dentalIncome+=net(d);bump(day,'income',net(d));share(d,'income',net(d));}}
  for(const c of charges){const day=localDay(c.createdAt);if(inRange(day)){services+=net(c);bump(day,'income',net(c));share(c,'income',net(c));}}
  for(const p of pays){const day=localDay(p.at);if(p.status==='Recorded'&&inRange(day)){received+=toPaisa(p.amount);byMethod[p.method]=(byMethod[p.method]||0)+toPaisa(p.amount);bump(day,'received',toPaisa(p.amount));share(p,'received',toPaisa(p.amount));}}
  for(const e of expenses){if(e.status==='Recorded'&&inRange(e.date)){spent+=toPaisa(e.amount);byCategory[e.category]=(byCategory[e.category]||0)+toPaisa(e.amount);bump(e.date,'expenses',toPaisa(e.amount));share(e,'expenses',toPaisa(e.amount));}}

  // Amounts due are shown for all time, not only the selected range.
  const dueItems=[...orders.map(o=>({sourceType:'order',source:o})),...sales.map(s=>({sourceType:'sale',source:s})),...visits.map(v=>({sourceType:'visit',source:v})),...charges.map(c=>({sourceType:'charge',source:c})),...dental.map(d=>({sourceType:'dental',source:d}))]
   .map(({sourceType,source})=>({sourceType,id:source.id,...(source.branchId?{branchId:source.branchId}:{}),number:source.number,patientName:source.patientName??null,createdAt:source.createdAt,total:net(source),due:net(source)-paidPaisa(pays,sourceType,source.id)}))
   .filter(x=>x.due>0).sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  const rupees=(m:Record<string,number>)=>Object.fromEntries(Object.entries(m).map(([k,v])=>[k,toRupees(v)]));
  // Stock sold is the pharmacy income of the range; stock in hand is valued now, before discounts. Expired and
  // inactive medicines are left out of the value because they cannot be expected to sell.
  const thisMonth=localDay(new Date().toISOString()).slice(0,7);
  const markup=(await store.list('pharmacySettings',tenant)).find(s=>s.id==='settings')?.value?.markup??DEFAULT_MARKUP;
  // Retail is the purchase price recorded on each sale line (sales made before sell prices existed were at retail).
  let soldRetail=0,soldUnits=0,retail=0,sell=0,units=0;const medicines=new Set<string>(),expired=new Set<string>();
  for(const s of sales)if(inRange(localDay(s.createdAt)))for(const i of s.items||[]){soldUnits+=i.quantity;soldRetail+=toPaisa(i.retailPrice??i.unitPrice)*i.quantity;}
  for(const m of await stockLines(store,tenant)){
   if(!m.active||!(m.stock>0))continue;
   if(m.expiry&&m.expiry<thisMonth){expired.add(m.id);continue;}
   medicines.add(m.id);units+=m.stock;retail+=toPaisa(m.price)*m.stock;sell+=toPaisa(sellPriceOf(m as any,markup))*m.stock;
  }
  res.json({
   from,to,
   ...(currentBranch()===ALL_BRANCHES?{byBranch:(await branchList(store,tenant)).map(b=>{const d=perBranch.get(b.id)||{income:0,received:0,expenses:0};return {id:b.id,name:b.name,income:toRupees(d.income),received:toRupees(d.received),expenses:toRupees(d.expenses)};})}:{}),
   medicineSales:{retail:toRupees(soldRetail),sell:toRupees(pharmacy),profit:toRupees(pharmacy-soldRetail)},
   stock:{sold:toRupees(pharmacy),soldUnits,sellValue:toRupees(sell),retailValue:toRupees(retail),profit:toRupees(sell-retail),units,medicines:medicines.size,expired:expired.size},
   income:{lab:toRupees(lab),pharmacy:toRupees(pharmacy),doctor:toRupees(doctor),services:toRupees(services),dental:toRupees(dentalIncome),total:toRupees(lab+pharmacy+doctor+services+dentalIncome)},
   received:{total:toRupees(received),byMethod:rupees(byMethod)},
   expenses:{total:toRupees(spent),byCategory:rupees(byCategory)},
   net:toRupees(received-spent),
   outstanding:{total:toRupees(dueItems.reduce((s,x)=>s+x.due,0)),items:dueItems.slice(0,50).map(x=>({...x,total:toRupees(x.total),due:toRupees(x.due)}))},
   daily:[...daily.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([date,d])=>({date,income:toRupees(d.income),received:toRupees(d.received),expenses:toRupees(d.expenses)})),
  });
 });
}
