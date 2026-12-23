import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { can, currentUser } from './access.js';
import { PAYMENT_METHODS } from './accounting.js';
import { toPaisa, toRupees, afterDiscount, discountTypeOf, parseAmountOff } from './pharmacy.js';
import { dentalLines, dentalDoctorOf } from './dental.js';
import { createVisit } from './visits.js';
import { acrossBranches } from './branches.js';

// Counter checkout: a patient's unpaid doctor fee and lab bills, with optional medicines, paid together.
// A bill discount (percent or rupees) is stored on the bill with who gave it; the bill keeps its
// original total, and amounts due and income use total − discount.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const KINDS={visit:'visits',order:'orders',dental:'dentalBills'} as const;
type BillType=keyof typeof KINDS;

/** Total, discount, paid and due of a bill, in paisa. */
export function billPaisa(source:Data,type:string,payments:Data[]){
 const total=toPaisa(source.total),discount=toPaisa(source.discount||0);
 const paid=payments.filter(p=>p.status==='Recorded'&&p.sourceType===type&&p.sourceId===source.id).reduce((s,p)=>s+toPaisa(p.amount),0);
 return {total,discount,paid,due:total-discount-paid};
}
const describe=(type:BillType,b:Data)=>type==='visit'
 ?['Doctor fee',[b.doctorName,b.doctorSpecialty].filter(Boolean).join(' · ')]
 :type==='dental'?['Dental treatment',(b.items||[]).map((x:Data)=>[x.name,x.option].filter(Boolean).join(' · ')+(x.quantity>1?` × ${x.quantity}`:'')).join(', ')]
 :['Lab tests',[...(b.packages||[]).map((p:Data)=>p.name),...(b.tests||[]).filter((x:Data)=>!x.packageId).map((x:Data)=>x.name)].join(', ')];
/** The priced lines of a lab bill: each package (with the tests it includes) and each single test. */
const linesOf=(type:BillType,b:Data)=>type==='visit'?[]:type==='dental'?(b.items||[]).map((x:Data)=>({name:[x.name,x.option].filter(Boolean).join(' · ')+(x.quantity>1?` × ${x.quantity}`:''),price:x.lineTotal})):[
 ...(b.packages||[]).map((p:Data)=>({name:p.name,price:p.price,includes:(b.tests||[]).filter((x:Data)=>x.packageId===p.id).map((x:Data)=>x.name)})),
 ...(b.tests||[]).filter((x:Data)=>!x.packageId).map((x:Data)=>({name:x.name,price:x.price})),
];
// A doctor fee is offered for a new visit when the patient's doctor has a fee and no fee bill was made
// for that doctor in the last 12 hours (so a bill made at registration today is not offered twice).
const NEW_VISIT='new',RECENT_MS=12*3_600_000;

export function registerCheckout(app:Express,store:Store,tenant:string,actorOf:()=>string,makeSale:(body:any)=>Promise<Data>){
 const patientOf=async(id:unknown)=>{
  const p=typeof id==='string'?(await store.list('patients',tenant)).find(x=>x.id===id):undefined;
  if(!p)fail('Choose a registered patient.');
  return p;
 };
 const openBills=async(patientId:string)=>{
  const payments=await store.list('payments',tenant),out:Data[]=[];
  const add=(type:BillType,list:Data[])=>{for(const b of list){if(b.patientId!==patientId||(type==='visit'&&b.status!=='Recorded'))continue;const a=billPaisa(b,type,payments);if(a.due<=0)continue;const [label,detail]=describe(type,b);out.push({sourceType:type,id:b.id,number:b.number,label,detail,lines:linesOf(type,b),createdAt:b.createdAt,total:toRupees(a.total),discount:toRupees(a.discount),paid:toRupees(a.paid),due:toRupees(a.due),source:b,amounts:a});}};
  add('visit',await store.list('visits',tenant));add('order',await store.list('orders',tenant));add('dental',await store.list('dentalBills',tenant));
  out.sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  const offer=await feeOffer(patientId);
  return offer?[offer,...out]:out;
 };
 /** The assigned doctor's fee as a bill not yet made, or null. */
 const feeOffer=async(patientId:string)=>{
  const patient=(await store.list('patients',tenant)).find(x=>x.id===patientId);
  if(!patient?.doctorId||patient.archived)return null;
  const doctor=(await store.list('doctors',tenant)).find(d=>d.id===patient.doctorId);
  if(!doctor?.active||!(doctor.fee>0))return null;
  // A fee billed today in another branch is not offered a second time.
  const visits=await acrossBranches(()=>store.list('visits',tenant));
  if(visits.some(v=>v.patientId===patientId&&v.doctorId===doctor.id&&v.status==='Recorded'&&Date.now()-Date.parse(v.createdAt)<RECENT_MS))return null;
  const total=toPaisa(doctor.fee);
  return {sourceType:'visit',id:NEW_VISIT,number:null,proposed:true,label:'Doctor fee',detail:[doctor.name,doctor.specialty].filter(Boolean).join(' · '),lines:[],createdAt:null,total:doctor.fee,discount:0,paid:0,due:doctor.fee,
   source:{id:NEW_VISIT,patientName:patient.name},amounts:{total,discount:0,paid:0,due:total}};
 };
 const view=({source,amounts,...b}:Data)=>b;

 app.get('/api/patients/:id/bills',async(req,res)=>{res.json((await openBills((await patientOf(String(req.params.id))).id)).map(view));});

 app.post('/api/checkout',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{},actor=actorOf(),u=currentUser();
  const unknown=Object.keys(b).filter(k=>!['patientId','items','suggestionId','bills','charges','dental','amount','method'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const items=b.items??[],chosen=b.bills??[],extra=b.charges??[],dentalIn=b.dental??[];
  if(!Array.isArray(items)||!Array.isArray(chosen)||chosen.length>20||!Array.isArray(extra)||extra.length>20)fail('Send medicines, up to 20 bills and up to 20 charges.');
  if(!items.length&&!chosen.length&&!extra.length&&!(Array.isArray(dentalIn)&&dentalIn.length))fail('Add a medicine, a charge or choose a bill to pay.');
  // Dental treatments are only for a patient whose assigned doctor is in the Dentist category.
  const dental=await dentalLines(store,tenant,dentalIn);
  const dentalPatient=dental.length?await patientOf(b.patientId):null,dentist=dentalPatient?await dentalDoctorOf(store,tenant,dentalPatient):null;
  if(dentalPatient&&(!dentist||dentalPatient.archived))fail('Dental treatments need a patient assigned to a dentist.');
  // Charges typed in at the counter (for example Nursing), each with an optional percent or rupee discount.
  const charges=extra.map((c:any)=>{
   if(!c||typeof c!=='object'||Object.keys(c).some(k=>!['description','amount','discountType','discount'].includes(k)))fail('Each charge has a description, an amount and an optional discount.');
   const description=typeof c.description==='string'?c.description.trim().replace(/\s+/g,' '):'';
   if(description.length<2||description.length>80)fail('Each charge description must be 2–80 characters.');
   const amount=parseAmountOff(c.amount,'Each charge amount');
   if(!(amount>0)||amount>1_000_000)fail('Each charge amount must be more than 0 and at most 1,000,000.');
   const type=discountTypeOf(c.discountType),given=c.discount!==undefined&&c.discount!==null&&c.discount!=='';
   const value=!given?0:type==='amount'?parseAmountOff(c.discount,'Charge discount'):c.discount;
   if(type==='percent'&&given&&(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100||Math.abs(value*100-Math.round(value*100))>1e-6))fail('Charge discount must be a percent from 0 to 100 with at most 2 decimals.');
   const net=afterDiscount(toPaisa(amount),type,value,description);
   return {description,amount,...(value?{discountType:type,discount:value}:{}),lineTotal:toRupees(net)};
  });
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
  const chargePatient=(items.length||charges.length)&&b.patientId?await patientOf(b.patientId):null;
  const billsDue=plan.reduce((s,p)=>s+p.duePaisa,0),chargesPaisa=charges.reduce((s:number,c:any)=>s+toPaisa(c.lineTotal),0),dentalPaisa=dental.reduce((s:number,c:any)=>s+toPaisa(c.lineTotal),0);

  // 2. The sale (it checks stock and saves nothing if any line fails).
  const sale=items.length?await makeSale({items,patientId:b.patientId||null,suggestionId:b.suggestionId}):null;
  const grand=billsDue+chargesPaisa+dentalPaisa+(sale?toPaisa(sale.total):0);
  if(toPaisa(amount)>grand)fail(sale?`Sale ${sale.number} was recorded, but the amount received is more than the total. Record the payment from Accounting → Amounts due.`:'The amount received is more than the total.');

  // 3. Discounts, then the money received: bills first in the order shown, then the medicines.
  const at=new Date().toISOString(),checkoutId=randomUUID(),number='CO-'+checkoutId.slice(0,8).toUpperCase();
  // The offered doctor fee becomes a real fee bill now that everything has been checked.
  for(const p of plan)if(p.bill.proposed){
   const visit=await createVisit(store,tenant,await patientOf(b.patientId),actor);
   if(!visit)fail('The doctor fee could not be billed: the doctor is inactive or has no fee. Refresh and try again.',409);
   const [label,detail]=describe('visit',visit);
   p.bill={...p.bill,id:visit.id,number:visit.number,label,detail,proposed:false,total:visit.total,source:visit,amounts:{total:toPaisa(visit.total),discount:0,paid:0,due:toPaisa(visit.total)}};
   p.duePaisa=p.bill.amounts.total-(p.discountPaisa??0);
  }
  // Typed-in charges are saved as one bill of their own, so they show in Accounting like other bills.
  let chargeBill:Data|null=null;
  if(charges.length){const id=randomUUID();chargeBill=await store.add('charges',tenant,{id,number:'SVC-'+id.slice(0,8).toUpperCase(),patientId:chargePatient?.id??null,patientName:chargePatient?.name??null,items:charges,total:toRupees(chargesPaisa),checkoutId,createdAt:at,actor});}
  let dentalBill:Data|null=null;
  if(dental.length){const id=randomUUID();dentalBill=await store.add('dentalBills',tenant,{id,number:'DEN-'+id.slice(0,8).toUpperCase(),patientId:dentalPatient!.id,patientName:dentalPatient!.name,doctorId:dentist!.id,doctorName:dentist!.name,items:dental,total:toRupees(dentalPaisa),saving:dental.reduce((s:number,x:any)=>s+x.saving,0),checkoutId,createdAt:at,actor});}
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
  for(const [i,bill] of bills.entries())bill.paidNow=toRupees(await pay(bill.sourceType,{...plan[i].bill.source},toPaisa(bill.due)));
  const chargesPaid=chargeBill?await pay('charge',chargeBill,chargesPaisa):0;
  const dentalPaid=dentalBill?await pay('dental',dentalBill,dentalPaisa):0;
  const salePaid=sale?await pay('sale',sale,toPaisa(sale.total)):0;
  res.status(201).json({id:checkoutId,number,createdAt:at,actor,patientName:dentalPatient?.name??chargePatient?.name??sale?.patientName??plan[0]?.bill.source.patientName??null,sale,bills,charges:chargeBill,chargesPaid:toRupees(chargesPaid),dental:dentalBill,dentalPaid:toRupees(dentalPaid),salePaid:toRupees(salePaid),
   total:toRupees(grand),received:amount,method:amount>0?b.method:null,payments});
 });
}
