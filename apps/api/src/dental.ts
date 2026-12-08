import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { currentTenant } from './access.js';
import { builtInStarterOn } from './platform.js';
import { toPaisa, toRupees, afterDiscount, discountTypeOf, parseAmountOff } from './pharmacy.js';
import { parseTeeth } from './dental-chart.js';

// Dental treatments and their prices, editable by each clinic. Every clinic starts once from the
// treatment price list below (promo price charged, earlier price kept to show the saving). A treatment
// has one price, a price range staff choose within, or options such as the crown type.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const STARTER_ACTOR='CareAxis starter list',MAX=10_000_000;
type Option={id:string;name:string;price:number;originalPrice:number|null};
const t=(id:string,name:string,price:number|null,originalPrice:number|null,extra:Partial<Data>={})=>({id,name,kind:'treatment',price,originalPrice,minPrice:null,maxPrice:null,options:[] as Option[],perUnit:false,unit:'',description:'',...extra});
const STARTER=[
 t('consultation-xray','Dental Consultation + X-Ray',0,null,{description:'Free check-up and X-ray'}),
 t('scaling-polishing','Scaling & Polishing',3000,4500),
 t('simple-extraction','Simple Extraction',2500,3500),
 t('surgical-extraction','Surgical Extraction',null,null,{minPrice:7000,maxPrice:12000}),
 t('composite-filling','Composite Filling',3500,4500),
 t('root-canal','Root Canal (RCT)',8000,null),
 t('pfm-crown','PFM Crown',7500,9000),
 t('zirconia-crown','Zirconia Crown',17000,22000),
 t('bridge','Bridge',null,null,{perUnit:true,unit:'unit',options:[{id:'pfm',name:'PFM crown',price:7500,originalPrice:9000},{id:'zirconia',name:'Zirconia crown',price:17000,originalPrice:22000}],description:'Same as crown'}),
 t('veneer','Veneer',22000,28000,{perUnit:true,unit:'tooth'}),
 t('smile-makeover','Smile Makeover',16000,20000,{perUnit:true,unit:'tooth'}),
 t('dental-implant','Dental Implant',70000,90000),
 t('metal-braces','Metal Braces',95000,120000),
 t('clear-aligners','Clear Aligners',180000,220000),
 t('implant-pfm-crown','Implant + PFM Crown',75000,99000,{kind:'package',description:'Implant, abutment and crown'}),
 t('implant-zirconia-crown','Implant + Zirconia Crown',85000,112000,{kind:'package',description:'Implant, abutment and premium crown'}),
 t('rct-pfm-crown','RCT + PFM Crown',14500,19000,{kind:'package'}),
 t('rct-zirconia-crown','RCT + Zirconia Crown',24000,32000,{kind:'package'}),
 t('annual-care-plan','Annual Care Plan',5000,null,{kind:'package',description:'2 scalings + 1 check-up per year'}),
];
export const DENTAL_STARTER_COUNT=STARTER.length;

const addOnce=async(store:Store,kind:string,tenant:string,row:Data)=>{try{await store.add(kind,tenant,row);}catch(e:any){if(e.status!==409)throw e;}};
async function load(store:Store,tenant:string){
 if((await store.list('dentalStarter',tenant)).some(x=>x.id==='v1'))return;
 const at=new Date().toISOString(),have=await store.list('dentalTreatments',tenant),norm=(s:unknown)=>String(s).trim().toLowerCase();
 for(const x of STARTER)if(!have.some(h=>h.id===x.id||norm(h.name)===norm(x.name)))await addOnce(store,'dentalTreatments',tenant,{...x,active:true,createdAt:at,updatedAt:at,updatedBy:STARTER_ACTOR});
 await addOnce(store,'dentalStarter',tenant,{id:'v1',at});
}
const inflight=new Map<string,Promise<void>>();
export function ensureDental(store:Store,tenant:string):Promise<void>{
 if(!builtInStarterOn())return Promise.resolve();
 const key=currentTenant();let running=inflight.get(key);
 if(!running){running=load(store,tenant).finally(()=>inflight.delete(key));inflight.set(key,running);}
 return running;
}

/** A doctor counts as a dentist when the category (stored as specialty) names dentistry. */
export const isDentist=(doctor:Data|undefined|null)=>!!doctor&&/dent/i.test(String(doctor.specialty||''));
export async function dentalDoctorOf(store:Store,tenant:string,patient:Data){
 const doctor=patient.doctorId?(await store.list('doctors',tenant)).find(d=>d.id===patient.doctorId):null;
 return isDentist(doctor)?doctor:null;
}

const money=(v:unknown,label:string,min=0)=>{if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>MAX)fail(`${label} must be a whole number of rupees from ${min} to 10,000,000.`);return v;};
const optMoney=(v:unknown,label:string)=>v===undefined||v===null||v===''?null:money(v,label);
const text=(v:unknown,label:string,min:number,max:number)=>{if(v===undefined||v===null)v='';if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);return v.trim().replace(/\s+/g,' ');};
const FIELDS=['name','kind','price','originalPrice','minPrice','maxPrice','options','perUnit','unit','description','active'];
/** Checks a treatment; exactly one way of pricing: a price, a range, or options. */
function parseTreatment(b:any,base:Data|null){
 const unknown=Object.keys(b).filter(k=>!FIELDS.includes(k));if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
 const v:Data={...(base||{id:''}),...b} as Data;
 const out:Data={id:v.id,name:text(v.name,'Treatment name',2,80),kind:v.kind==='package'?'package':v.kind==='treatment'||v.kind===undefined?'treatment':fail('Type must be treatment or package.'),
  perUnit:v.perUnit===undefined?false:typeof v.perUnit==='boolean'?v.perUnit:fail('Per unit must be true or false.'),unit:text(v.unit??'','Unit',0,20),description:text(v.description??'','Description',0,120),
  active:v.active===undefined?true:typeof v.active==='boolean'?v.active:fail('Active must be true or false.')};
 const options=v.options??[];
 if(!Array.isArray(options)||options.length>6)fail('Add up to 6 options.');
 out.options=options.map((o:any,i:number)=>{if(!o||typeof o!=='object')fail('Each option needs a name and a price.');const price=money(o.price,'Option price');const originalPrice=optMoney(o.originalPrice,'Option earlier price');if(originalPrice!==null&&originalPrice<price)fail('An earlier price cannot be lower than the price.');return {id:typeof o.id==='string'&&/^[a-z0-9-]{1,30}$/.test(o.id)?o.id:'opt'+(i+1)+'-'+randomUUID().slice(0,4),name:text(o.name,'Option name',1,40),price,originalPrice};});
 if(new Set(out.options.map((o:Option)=>o.id)).size!==out.options.length)fail('Each option needs its own id.');
 const min=optMoney(v.minPrice,'Lowest price'),max=optMoney(v.maxPrice,'Highest price'),price=optMoney(v.price,'Price'),original=optMoney(v.originalPrice,'Earlier price');
 if(out.options.length){if(price!==null||min!==null||max!==null)fail('A treatment with options takes its prices from the options.');Object.assign(out,{price:null,minPrice:null,maxPrice:null,originalPrice:null});}
 else if(min!==null||max!==null){if(min===null||max===null||min>=max)fail('Give a lowest and a highest price, the lowest first.');if(price!==null)fail('A treatment with a price range has no single price.');Object.assign(out,{price:null,minPrice:min,maxPrice:max,originalPrice:null});}
 else{if(price===null)fail('Set a price, a price range or options.');if(original!==null&&original<price)fail('An earlier price cannot be lower than the price.');Object.assign(out,{price,minPrice:null,maxPrice:null,originalPrice:original});}
 return out;
}

/** Turns the dental lines sent at the counter into bill lines, priced from the clinic's list. */
export async function dentalLines(store:Store,tenant:string,lines:unknown){
 if(!Array.isArray(lines)||lines.length>20)fail('Send up to 20 dental treatments.');
 const list=await store.list('dentalTreatments',tenant);
 return lines.map((l:any)=>{
  if(!l||typeof l!=='object'||Object.keys(l).some(k=>!['treatmentId','optionId','price','quantity','discountType','discount','teeth'].includes(k)))fail('Each dental line has a treatment, a quantity and an optional price, option, discount and teeth.');
  const tr=list.find(x=>x.id===l.treatmentId);
  if(!tr)fail('Choose dental treatments from the list.');
  if(!tr.active)fail(`${tr.name} is switched off. Turn it on under Dental first.`);
  const quantity=l.quantity===undefined?1:l.quantity,teeth=parseTeeth(l.teeth,`${tr.name}: teeth`);
  if(!Number.isInteger(quantity)||quantity<1||quantity>(tr.perUnit?32:10))fail(`${tr.name}: quantity must be 1–${tr.perUnit?32:10}.`);
  let unitPrice:number,originalPrice:number|null=null,option='';
  if(tr.options?.length){
   const o=tr.options.find((x:Option)=>x.id===l.optionId);if(!o)fail(`${tr.name}: choose ${tr.options.map((x:Option)=>x.name).join(' or ')}.`);
   unitPrice=o.price;originalPrice=o.originalPrice;option=o.name;
  }else if(tr.minPrice!==null&&tr.minPrice!==undefined){
   unitPrice=money(l.price,`${tr.name} price`,tr.minPrice);if(unitPrice>tr.maxPrice)fail(`${tr.name}: the price must be from ${tr.minPrice} to ${tr.maxPrice}.`);
  }else{if(l.price!==undefined||l.optionId!==undefined)fail(`${tr.name} has a fixed price.`);unitPrice=tr.price;originalPrice=tr.originalPrice??null;}
  const type=discountTypeOf(l.discountType),given=l.discount!==undefined&&l.discount!==null&&l.discount!=='';
  const value=!given?0:type==='amount'?parseAmountOff(l.discount,'Treatment discount'):l.discount;
  if(type==='percent'&&given&&(typeof value!=='number'||!Number.isFinite(value)||value<0||value>100||Math.abs(value*100-Math.round(value*100))>1e-6))fail('Treatment discount must be a percent from 0 to 100 with at most 2 decimals.');
  const gross=toPaisa(unitPrice)*quantity,net=afterDiscount(gross,type,value,tr.name);
  return {treatmentId:tr.id,name:tr.name,option,unit:tr.perUnit?tr.unit:'',unitPrice,originalPrice,quantity,...(teeth.length?{teeth}:{}),...(value?{discountType:type,discount:value}:{}),lineTotal:toRupees(net),
   saving:toRupees((originalPrice!==null?(toPaisa(originalPrice)-toPaisa(unitPrice))*quantity:0)+gross-net)};
 });
}

export function registerDental(app:Express,store:Store,tenant:string,actorOf:()=>string){
 const ensure=(_q:unknown,_s:unknown,next:(e?:unknown)=>void)=>{ensureDental(store,tenant).then(()=>next(),next);};
 app.use('/api/dental',ensure);app.post('/api/checkout',ensure);
 app.get('/api/dental/treatments',async(_req,res)=>{res.json((await store.list('dentalTreatments',tenant)).sort((a,b)=>String(a.kind).localeCompare(String(b.kind))||String(a.name).localeCompare(String(b.name))));});
 app.post('/api/dental/treatments',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{};
  const v=parseTreatment(b,null),list=await store.list('dentalTreatments',tenant);
  if(list.some(x=>String(x.name).toLowerCase()===String(v.name).toLowerCase()))fail('A treatment with this name already exists.',409);
  const at=new Date().toISOString();
  res.status(201).json(await store.add('dentalTreatments',tenant,{...v,id:randomUUID(),createdAt:at,updatedAt:at,updatedBy:actorOf()}));
 });
 app.patch('/api/dental/treatments/:id',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{};
  if(!Object.keys(b).length)fail('Send at least one field to change.');
  const list=await store.list('dentalTreatments',tenant),tr=list.find(x=>x.id===String(req.params.id));
  if(!tr)fail('Treatment not found.',404);
  const v=parseTreatment(b,tr);
  if(list.some(x=>x.id!==tr.id&&String(x.name).toLowerCase()===String(v.name).toLowerCase()))fail('A treatment with this name already exists.',409);
  const {id,...changes}=v,at=new Date().toISOString(),actor=actorOf();
  res.json(await store.update('dentalTreatments',tenant,tr.id,{...changes,updatedAt:at,updatedBy:actor,history:[...(tr.history||[]),{at,actor,changes:Object.keys(b)}]}));
 });
}
