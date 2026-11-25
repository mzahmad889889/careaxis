import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { can, currentUser } from './access.js';
import { PAYMENT_METHODS } from './accounting.js';
import { toPaisa, toRupees, afterDiscount, discountTypeOf, parseAmountOff } from './pharmacy.js';

// Counter checkout: a patient's unpaid doctor fee and lab bills, with optional medicines, paid together.
// A bill discount (percent or rupees) is stored on the bill with who gave it; the bill keeps its
// original total, and amounts due and income use total − discount.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const KINDS={visit:'visits',order:'orders'} as const;
type BillType=keyof typeof KINDS;

/** Total, discount, paid and due of a bill, in paisa. */
export function billPaisa(source:Data,type:string,payments:Data[]){
 const total=toPaisa(source.total),discount=toPaisa(source.discount||0);
 const paid=payments.filter(p=>p.status==='Recorded'&&p.sourceType===type&&p.sourceId===source.id).reduce((s,p)=>s+toPaisa(p.amount),0);
 return {total,discount,paid,due:total-discount-paid};
}
const describe=(type:BillType,b:Data)=>type==='visit'
 ?['Doctor fee',[b.doctorName,b.doctorSpecialty].filter(Boolean).join(' · ')]
 :['Lab tests',[...(b.packages||[]).map((p:Data)=>p.name),...(b.tests||[]).filter((x:Data)=>!x.packageId).map((x:Data)=>x.name)].join(', ')];

export function registerCheckout(app:Express,store:Store,tenant:string,actorOf:()=>string,makeSale:(body:any)=>Promise<Data>){
 const patientOf=async(id:unknown)=>{
  const p=typeof id==='string'?(await store.list('patients',tenant)).find(x=>x.id===id):undefined;
  if(!p)fail('Choose a registered patient.');
  return p;
 };
 const openBills=async(patientId:string)=>{
  const payments=await store.list('payments',tenant),out:Data[]=[];
  const add=(type:BillType,list:Data[])=>{for(const b of list){if(b.patientId!==patientId||(type==='visit'&&b.status!=='Recorded'))continue;const a=billPaisa(b,type,payments);if(a.due<=0)continue;const [label,detail]=describe(type,b);out.push({sourceType:type,id:b.id,number:b.number,label,detail,createdAt:b.createdAt,total:toRupees(a.total),discount:toRupees(a.discount),paid:toRupees(a.paid),due:toRupees(a.due),source:b,amounts:a});}};
  add('visit',await store.list('visits',tenant));add('order',await store.list('orders',tenant));
  return out.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
 };
 const view=({source,amounts,...b}:Data)=>b;

 app.get('/api/patients/:id/bills',async(req,res)=>{res.json((await openBills((await patientOf(String(req.params.id))).id)).map(view));});

 app.post('/api/checkout',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{},actor=actorOf(),u=currentUser();
  const unknown=Object.keys(b).filter(k=>!['patientId','items','suggestionId','bills','amount','method'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const items=b.items??[],chosen=b.bills??[];
  if(!Array.isArray(items)||!Array.isArray(chosen)||chosen.length>20)fail('Send medicines and up to 20 bills.');
  if(!items.length&&!chosen.length)fail('Add a medicine or choose a bill to pay.');
  if(items.length&&!can(u,'sales.create'))fail('Your role does not allow this action. Ask an administrator if you need access.',403);
  const amount=b.amount===undefined||b.amount===null||b.amount===''?0:parseAmountOff(b.amount,'Amount received');
  if(amount>0&&(typeof b.method!=='string'||!PAYMENT_METHODS.includes(b.method)))fail(`Choose a payment method: ${PAYMENT_METHODS.join(', ')}.`);

  // 1. Check every bill and its discount before anything is saved.
  const plan:{bill:Data;type:BillType;discountPaisa:number|null;discountType:'percent'|'amount';discountValue:number;duePaisa:number}[]=[];
  if(chosen.length){
   const patient=await patientOf(b.patientId),open=await openBills(patient.id),seen=new Set<string>();
   for(const c of chosen){
    if(!c||typeof c!=='object'||!(c.sourceType in KINDS)||typeof c.id!=='string'||Object.keys(c).some(k=>!['sourceType','id','discountType','discount'].includes(k)))fail('Each bill needs its type and id, with an optional discount.');
    const key=c.sourceType+':'+c.id;if(seen.has(key))fail('List each bill once.');seen.add(key);
    const bill=open.find(x=>x.sourceType===c.sourceType&&x.id===c.id);
    if(!bill)fail('A chosen bill is already paid or does not belong to this patient. Refresh and try again.',409);
    const type=discountTypeOf(c.discountType),given=c.discount!==undefined&&c.discount!==null&&c.discount!=='';
    let discountPaisa:number|null=null,value=0;
    if(given){
     value=type==='amount'?parseAmountOff(c.discount,'Bill discount'):c.discount;
     if(type==='percent'&&(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100||Math.abs(value*100-Math.round(value*100))>1e-6))fail('Bill discount must be a percent from 0 to 100 with at most 2 decimals.');
     // The discount applies to the bill's original total and replaces any earlier discount.
     discountPaisa=bill.amounts.total-afterDiscount(bill.amounts.total,type,value,bill.number);
     if(discountPaisa>bill.amounts.total-bill.amounts.paid)fail(`${bill.number}: the discount is more than the amount still due.`);
    }
    plan.push({bill,type:c.sourceType,discountPaisa,discountType:type,discountValue:value,duePaisa:bill.amounts.total-(discountPaisa??bill.amounts.discount)-bill.amounts.paid});
   }
  }
  if(items.length&&b.patientId)await patientOf(b.patientId);
  const billsDue=plan.reduce((s,p)=>s+p.duePaisa,0);

  // 2. The sale (it checks stock and saves nothing if any line fails).
  const sale=items.length?await makeSale({items,patientId:b.patientId||null,suggestionId:b.suggestionId}):null;
  const grand=billsDue+(sale?toPaisa(sale.total):0);
  if(toPaisa(amount)>grand)fail(sale?`Sale ${sale.number} was recorded, but the amount received is more than the total. Record the payment from Accounting → Amounts due.`:'The amount received is more than the total.');

  // 3. Discounts, then the money received: bills first in the order shown, then the medicines.
  const at=new Date().toISOString(),checkoutId=randomUUID(),number='CO-'+checkoutId.slice(0,8).toUpperCase();
  const bills:Data[]=[];
  for(const p of plan){
   if(p.discountPaisa!==null&&p.discountPaisa!==p.bill.amounts.discount){
    const changes={discount:toRupees(p.discountPaisa),discountType:p.discountType,discountValue:p.discountValue,discountBy:actor,discountAt:at};
    await store.update(KINDS[p.type],tenant,p.bill.id,{...changes,discountHistory:[...(p.bill.source.discountHistory||[]),{at,actor,from:toRupees(p.bill.amounts.discount),to:changes.discount}]});
   }
   bills.push({sourceType:p.type,id:p.bill.id,number:p.bill.number,label:p.bill.label,detail:p.bill.detail,total:p.bill.total,discount:toRupees(p.discountPaisa??p.bill.amounts.discount),discountType:p.discountPaisa!==null?p.discountType:p.bill.source.discountType,discountValue:p.discountPaisa!==null?p.discountValue:p.bill.source.discountValue,previouslyPaid:p.bill.paid,due:toRupees(p.duePaisa),paidNow:0});
  }
  let left=toPaisa(amount);const payments:Data[]=[];
  const pay=async(sourceType:string,source:Data,max:number)=>{
   const take=Math.min(left,max);if(take<=0)return 0;left-=take;
   payments.push(await store.add('payments',tenant,{id:randomUUID(),sourceType,sourceId:source.id,sourceNumber:source.number,patientName:source.patientName??null,amount:toRupees(take),method:b.method,note:'Checkout '+number,checkoutId,status:'Recorded',at,actor}));
   return take;
  };
  for(const bill of bills)bill.paidNow=toRupees(await pay(bill.sourceType,{...plan.find(p=>p.bill.id===bill.id)!.bill.source},toPaisa(bill.due)));
  const salePaid=sale?await pay('sale',sale,toPaisa(sale.total)):0;
  res.status(201).json({id:checkoutId,number,createdAt:at,actor,patientName:sale?.patientName??plan[0]?.bill.source.patientName??null,sale,bills,salePaid:toRupees(salePaid),
   total:toRupees(grand),received:amount,method:amount>0?b.method:null,payments});
 });
}
