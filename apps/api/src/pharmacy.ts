import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import type { Notifier } from './notifications.js';
import { pendingSuggestion,completeSuggestion } from './clinical.js';
import { starterList,loadStarter } from './platform.js';
import { currentBranch,currentTenant,MAIN_BRANCH } from './access.js';
import { branchList,inBranch,medicineList,saveStock } from './branches.js';

// Pharmacy stock. No medicine list is built in: medicines are added by staff or imported from the
// laboratory's own list. Money is handled in whole paisa internally to avoid rounding drift.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const MAX_PRICE=1_000_000,MAX_STOCK=1_000_000;
export const toPaisa=(rupees:number)=>Math.round(rupees*100);
export const toRupees=(paisa:number)=>paisa/100;

const text=(label:string,min:number,max:number,optional=false)=>(v:unknown)=>{
 if(optional&&(v===undefined||v===null||v===''))return '';
 if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);
 return v.trim();
};
/** A percent from 0 to 100 with at most 2 decimals; empty means 0. */
function parseDiscount(v:unknown,label:string){
 if(v===undefined||v===null||v==='')return 0;
 if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>100||Math.abs(v*100-Math.round(v*100))>1e-6)fail(`${label} must be a percent from 0 to 100 with at most 2 decimals.`);
 return v;
}
/** A fixed discount in rupees with at most 2 decimals (0 or more). */
export function parseAmountOff(v:unknown,label:string){
 if(v===undefined||v===null||v==='')return 0;
 if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>10_000_000||Math.abs(v*100-Math.round(v*100))>1e-6)fail(`${label} must be an amount in rupees with at most 2 decimals.`);
 return v;
}
/** Paisa left after a percent or fixed-rupee discount on a gross amount; fails if the discount is larger. */
export function afterDiscount(grossPaisa:number,type:'percent'|'amount',value:number,label:string){
 const net=type==='amount'?grossPaisa-toPaisa(value):Math.round(grossPaisa*(100-value)/100);
 if(net<0)fail(`${label}: the discount is more than the amount.`);
 return net;
}
export const discountTypeOf=(v:unknown)=>{if(v===undefined||v===null||v==='percent')return 'percent' as const;if(v==='amount')return 'amount' as const;return fail('Discount type must be percent or amount.');};
export const DEFAULT_MARKUP=10;
/**
 * Sell price used at the counter: the medicine's own sell price when set, otherwise its retail price
 * plus the workspace markup %, rounded to paisa.
 */
export const sellPriceOf=(m:{price:number;sellPrice?:number|null},markup:number)=>m.sellPrice??Math.round(m.price*(100+markup))/100;
const BARCODE=/^[A-Za-z0-9][A-Za-z0-9.\-]{2,63}$/;
const wholeNumber=(label:string,max:number,optional=false)=>(v:unknown)=>{
 if(optional&&(v===undefined||v===null||v===''))return 0;
 if(typeof v!=='number'||!Number.isInteger(v)||v<0||v>max)fail(`${label} must be a whole number from 0 to ${max.toLocaleString('en-US')}.`);
 return v;
};
const validators={
 name:text('Medicine name',2,120),
 strength:text('Strength',0,40,true),
 form:text('Form',2,30),
 price:(v:unknown)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>MAX_PRICE||Math.abs(v*100-Math.round(v*100))>1e-6)fail('Price must be more than 0 and up to 1,000,000 rupees, with at most 2 decimals.');return v;},
 stock:wholeNumber('Stock',MAX_STOCK),
 reorderLevel:wholeNumber('Reorder level',MAX_STOCK,true),
 expiry:(v:unknown)=>{if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(v))fail('Expiry must be a month in the form YYYY-MM.');return v;},
 // Default discount given at sale, in percent. Staff can change it on each sale line.
 discount:(v:unknown)=>parseDiscount(v,'Discount'),
 // Empty sell price means "retail price + markup".
 sellPrice:(v:unknown)=>{if(v===undefined||v===null||v==='')return null;if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>MAX_PRICE||Math.abs(v*100-Math.round(v*100))>1e-6)fail('Sell price must be more than 0 and up to 1,000,000 rupees, with at most 2 decimals.');return v;},
 // Barcode printed on the pack, read by a scanner. Letters, numbers, dots and dashes.
 barcode:(v:unknown)=>{if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||!BARCODE.test(v.trim()))fail('Barcode must be 3–64 letters, numbers, dots or dashes.');return v.trim();},
 active:(v:unknown)=>{if(typeof v!=='boolean')fail('Active must be true or false.');return v;},
};
type Field=keyof typeof validators;
const CREATE:Field[]=['name','strength','form','price','sellPrice','discount','barcode','stock','reorderLevel','expiry'];
const EDIT:Field[]=['name','strength','form','price','sellPrice','discount','barcode','reorderLevel','expiry','active'];
const key=(m:{name:string;strength:string;form:string})=>[m.name,m.strength,m.form].map(x=>x.trim().toLowerCase().replace(/\s+/g,' ')).join('|');

function parseMedicine(body:any){
 if(!body||typeof body!=='object')fail('Send the medicine details.');
 const unknown=Object.keys(body).filter(k=>!(CREATE as string[]).includes(k)&&body[k]!==undefined);
 if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
 return Object.fromEntries(CREATE.map(k=>[k,validators[k](body[k])])) as {name:string;strength:string;form:string;price:number;sellPrice:number|null;discount:number;barcode:string;stock:number;reorderLevel:number;expiry:string};
}

export function registerPharmacy(app:Express,store:Store,tenant:string,actorOf:()=>string,notifier?:Notifier){
 // Pharmacists are told when a medicine drops to its reorder level (only when it crosses it).
 const checkLow=async(before:Data,after:number)=>{
  const level=before.reorderLevel||0;
  if(notifier&&before.active&&level>0&&before.stock>level&&after<=level)await notifier.toRole('pharmacy',{type:'stock.low',params:{medicine:[before.name,before.strength].filter(Boolean).join(' '),stock:after},medicineId:before.id});
 };
 // Names and prices are shared; quantity, expiry, reorder level and revision are those of the current branch.
 const medicines=()=>medicineList(store,tenant);
 const findMedicine=async(id:string)=>{const m=(await medicines()).find(x=>x.id===id);if(!m)fail('Medicine not found.',404);return m;};
 const move=(medicine:Data,type:string,from:number,to:number,reason:string,extra:object={})=>
  store.add('stockMovements',tenant,{id:randomUUID(),medicineId:medicine.id,type,from,to,change:to-from,reason,at:new Date().toISOString(),actor:actorOf(),...extra});
 const create=async(m:ReturnType<typeof parseMedicine>)=>{
  const at=new Date().toISOString();
  const elsewhere=currentBranch()!==MAIN_BRANCH;
  let record=await store.add('medicines',tenant,{id:randomUUID(),...m,...(elsewhere?{stock:0,expiry:''}:{}),active:true,rev:0,createdAt:at,updatedAt:at,updatedBy:actorOf()});
  if(elsewhere)record=(await saveStock(store,tenant,record,{stock:m.stock,expiry:m.expiry},0))!;
  await move(record,'Opening stock',0,m.stock,'Added to catalog');
  return record;
 };

 // Pharmacy settings for this workspace. Markup is added to the retail price when no sell price is set.
 const settings=async()=>({markup:DEFAULT_MARKUP,...((await store.list('pharmacySettings',tenant)).find(s=>s.id==='settings')?.value||{})});
 app.get('/api/pharmacy/settings',async(_req,res)=>{res.json(await settings());});
 app.put('/api/pharmacy/settings',async(req,res)=>{
  const markup=req.body?.markup;
  if(typeof markup!=='number'||!Number.isFinite(markup)||markup<0||markup>500||Math.abs(markup*100-Math.round(markup*100))>1e-6)fail('Markup must be a percent from 0 to 500 with at most 2 decimals.');
  const value={markup},existing=(await store.list('pharmacySettings',tenant)).find(s=>s.id==='settings');
  if(existing)await store.update('pharmacySettings',tenant,'settings',{value,updatedAt:new Date().toISOString(),updatedBy:actorOf()});
  else await store.add('pharmacySettings',tenant,{id:'settings',value,updatedAt:new Date().toISOString(),updatedBy:actorOf()});
  // Optionally make every medicine follow the markup again (clears hand-set sell prices).
  let reset=0;
  if(req.body?.resetCustom===true)for(const m of await medicines())if(m.sellPrice!=null){await store.update('medicines',tenant,m.id,{sellPrice:null,updatedAt:new Date().toISOString(),updatedBy:actorOf()});reset++;}
  res.json({...value,reset});
 });
 const barcodeTaken=async(code:string,exceptId?:string)=>!!code&&(await medicines()).some(m=>m.barcode===code&&m.id!==exceptId);
 app.get('/api/medicines/barcode/:code',async(req,res)=>{
  const m=(await medicines()).find(x=>x.barcode&&x.barcode===String(req.params.code).trim());
  if(!m)fail('No medicine has this barcode.',404);
  res.json(m);
 });

 // An empty pharmacy gets the starter list (stock 0) automatically, once. The marker record makes
 // simultaneous first visits load it only one time.
 const autoStarter=async()=>{
  if(!(await starterList(store)).length)return false;
  try{await store.add('pharmacySettings',tenant,{id:'starter-loaded',at:new Date().toISOString()});}catch{return false;}
  await loadStarter(store,currentTenant(),'CareAxis starter list');return true;
 };
 app.get('/api/medicines',async(_req,res)=>{
  let list=await medicines();
  if(!list.length&&await autoStarter())list=await medicines();
  res.json(list.sort((a,b)=>String(a.name).localeCompare(String(b.name))||String(a.strength).localeCompare(String(b.strength))));});

 // Starter medicine list published by the platform owner: how many this workspace does not have yet.
 app.get('/api/medicines/starter',async(_req,res)=>{
  const have=new Set((await medicines()).map(x=>key(x as any)));
  const items=await starterList(store);
  res.json({total:items.length,missing:items.filter(s=>!have.has(key({name:s.name,strength:s.strength||'',form:s.form}))).length});
 });
 app.post('/api/medicines/starter/load',async(_req,res)=>{res.json(await loadStarter(store,currentTenant(),actorOf()));});

 app.post('/api/medicines',async(req,res)=>{const actor=actorOf();
  const m=parseMedicine(req.body);
  if((await medicines()).some(x=>key(x as any)===key(m)))fail('This medicine (same name, strength and form) is already in stock. Edit its quantity instead.',409);
  if(await barcodeTaken(m.barcode))fail('Another medicine already has this barcode.',409);
  res.status(201).json(await create(m));
 });

 // Imports up to 100 rows per request; the web app sends larger lists in batches. A row for a medicine
 // already in stock (same name, strength and form) is skipped, or with existing:"add" its quantity is
 // added as stock received and its price and discount are updated to the row's values.
 app.post('/api/medicines/import',async(req,res)=>{const actor=actorOf();
  const rows=req.body?.rows,mode=req.body?.existing??'skip';
  if(!Array.isArray(rows)||!rows.length||rows.length>100)fail('Send between 1 and 100 rows per import request.');
  if(mode!=='skip'&&mode!=='add')fail('existing must be skip or add.');
  const byKey=new Map((await medicines()).map(x=>[key(x as any),x]));
  const created:Data[]=[],updated:Data[]=[],skipped:{row:number;name:string}[]=[],errors:{row:number;error:string}[]=[];
  for(const [i,row] of rows.entries()){
   let m;try{m=parseMedicine(row);}catch(e:any){errors.push({row:i+1,error:e.message});continue;}
   const found=byKey.get(key(m));
   if(m.barcode&&await barcodeTaken(m.barcode,found?.id)){errors.push({row:i+1,error:'Another medicine already has this barcode.'});continue;}
   if(!found){const record=await create(m);byKey.set(key(m),record);created.push(record);continue;}
   if(mode==='skip'){skipped.push({row:i+1,name:m.name});continue;}
   try{
    const r=await addStock(found.id,m.stock,{price:m.price,discount:m.discount,...(m.sellPrice!=null?{sellPrice:m.sellPrice}:{}),...(m.barcode?{barcode:m.barcode}:{})},'Imported');
    byKey.set(key(m),r);updated.push(r);
   }catch(e:any){errors.push({row:i+1,error:e.message});}
  }
  res.json({created,updated,skipped,errors});
 });

 app.patch('/api/medicines/:id',async(req,res)=>{const actor=actorOf();
  const body=req.body&&typeof req.body==='object'?req.body:{};
  const keys=Object.keys(body);
  if(!keys.length)fail('Send at least one field to change.');
  if(keys.includes('stock'))fail('Change the quantity with "Set quantity" so the change is recorded with a reason.');
  const unknown=keys.filter(k=>!(EDIT as string[]).includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const values=Object.fromEntries(keys.map(k=>[k,validators[k as Field](body[k])]));
  const m=await findMedicine(String(req.params.id));
  const next={...m,...values} as any;
  if((await medicines()).some(x=>x.id!==m.id&&key(x as any)===key(next)))fail('Another medicine already has this name, strength and form.',409);
  if('barcode' in values&&await barcodeTaken(values.barcode as string,m.id))fail('Another medicine already has this barcode.',409);
  const stamp={updatedAt:new Date().toISOString(),updatedBy:actor};
  if(currentBranch()===MAIN_BRANCH){res.json(await store.update('medicines',tenant,m.id,{...values,...stamp}));return;}
  // In another branch, expiry and reorder level are that branch's own; the rest is shared.
  const {expiry,reorderLevel,...shared}=values as any,own={...(expiry!==undefined&&expiry!==m.expiry?{expiry}:{}),...(reorderLevel!==undefined&&reorderLevel!==m.reorderLevel?{reorderLevel}:{})};
  if(Object.keys(shared).length)await store.update('medicines',tenant,m.id,{...shared,...stamp});
  if(Object.keys(own).length)await retry(async()=>saveStock(store,tenant,m,own,(await findMedicine(m.id)).rev||0));
  res.json(await findMedicine(m.id));
 });

 // Sets the counted quantity. With expectedRev (the revision the user saw), a concurrent change is refused.
 app.put('/api/medicines/:id/stock',async(req,res)=>{const actor=actorOf();
  const quantity=validators.stock(req.body?.quantity);
  const reason=text('Reason',2,200)(req.body?.reason);
  const seen=req.body?.expectedRev;
  if(seen!==undefined&&(!Number.isInteger(seen)||seen<0))fail('expectedRev must be a whole number.');
  const m=await findMedicine(String(req.params.id));
  const rev=seen??(m.rev||0);
  const updated=await saveStock(store,tenant,m,{stock:quantity},rev,{updatedAt:new Date().toISOString(),updatedBy:actor});
  if(!updated)fail('This medicine was changed by someone else. Refresh and check the quantity before saving.',409);
  await move(m,'Adjustment',m.stock,quantity,reason);
  await checkLow(m,quantity);
  res.json(updated);
 });

 app.get('/api/medicines/:id/movements',async(req,res)=>{const actor=actorOf();
  const m=await findMedicine(String(req.params.id));
  res.json((await store.list('stockMovements',tenant)).filter(x=>x.medicineId===m.id).sort((a,b)=>String(a.at).localeCompare(String(b.at))));
 });

 /** Repeats a guarded save while others are changing the same stock. */
 const retry=async(save:()=>Promise<Data|null>)=>{for(let i=0;i<8;i++)if(await save())return;fail('Stock is changing quickly. Please try again.',409);};

 /** Takes quantity off stock with a revision guard, retrying on concurrent changes. */
 const takeStock=async(medicineId:string,quantity:number)=>{
  for(let attempt=0;attempt<8;attempt++){
   const m=(await medicines()).find(x=>x.id===medicineId);
   if(!m)fail('A selected medicine no longer exists.',409);
   if(!m.active)fail(`${m.name} is inactive and cannot be sold.`,409);
   if(m.stock<quantity)fail(`Not enough stock of ${m.name}${m.strength?' '+m.strength:''}: ${m.stock} available.`,409);
   const updated=await saveStock(store,tenant,m,{stock:m.stock-quantity},m.rev||0);
   if(updated)return {before:m,after:updated};
  }
  fail('Stock is changing quickly. Please try again.',409);
 };
 const putBack=async(medicineId:string,quantity:number)=>{
  for(let attempt=0;attempt<8;attempt++){
   const m=(await medicines()).find(x=>x.id===medicineId);if(!m)return;
   if(await saveStock(store,tenant,m,{stock:m.stock+quantity},m.rev||0))return;
  }
 };

 /** Adds received quantity (and optionally new price/discount) with a revision guard. */
 const receive=async(medicineId:string,quantity:number,changes:Record<string,unknown>,expiryOf?:(m:Data)=>string)=>{
  for(let attempt=0;attempt<8;attempt++){
   const m=(await medicines()).find(x=>x.id===medicineId);if(!m)fail('Medicine not found.',404);
   const own=expiryOf?{expiry:expiryOf(m)}:{};
   const stamp={updatedAt:new Date().toISOString(),updatedBy:actorOf()},main=currentBranch()===MAIN_BRANCH;
   let updated=await saveStock(store,tenant,m,{stock:m.stock+quantity,...own},m.rev||0,{...changes,...stamp});
   if(updated&&!main&&Object.keys(changes).length)updated={...updated,...await store.update('medicines',tenant,m.id,{...changes,...stamp}),stock:updated.stock,expiry:updated.expiry,reorderLevel:updated.reorderLevel,rev:updated.rev} as Data;
   if(updated)return {before:m,after:updated};
  }
  return fail('Stock is changing quickly. Please try again.',409);
 };
 const addStock=async(medicineId:string,quantity:number,changes:Record<string,unknown>,reason:string)=>{
  const {before,after}=await receive(medicineId,quantity,changes);
  if(quantity)await move(before,'New stock received',before.stock,before.stock+quantity,reason);
  return after;
 };

 // Sends stock to another branch of the clinic. It is taken from this branch first and put back if the other
 // branch could not be updated; both branches keep a movement with the same transfer id.
 app.post('/api/medicines/:id/transfer',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{},unknown=Object.keys(b).filter(k=>!['toBranchId','quantity','note'].includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const quantity=b.quantity,note=text('Note',0,200,true)(b.note),from=currentBranch(),branches=await branchList(store,tenant);
  if(!Number.isInteger(quantity)||quantity<1||quantity>MAX_STOCK)fail('Quantity must be a whole number of at least 1.');
  const to=branches.find(x=>x.id===b.toBranchId),source=branches.find(x=>x.id===from)!;
  if(!to||to.id===from)fail('Choose another branch of this clinic.');
  const m=await findMedicine(String(req.params.id));
  if(!m.active)fail(`${m.name} is inactive. Reactivate it first.`,409);
  const taken=(await takeStock(m.id,quantity))!,transfer={transferId:randomUUID()},say=(s:string)=>[s,note].filter(Boolean).join(' · ');
  // One expiry is kept per medicine and branch: the earliest of the stock already there and the stock received.
  const expiryOf=(there:Data)=>(there.stock>0?[there.expiry,taken.before.expiry].filter(Boolean).sort()[0]:taken.before.expiry)||'';
  let there:Data;
  try{there=(await inBranch(to.id,()=>receive(m.id,quantity,{},expiryOf))).before;}catch(e){await putBack(m.id,quantity);throw e;}
  await move(taken.before,'Transfer out',taken.before.stock,taken.before.stock-quantity,say('To '+to.name),transfer);
  await inBranch(to.id,()=>move(there,'Transfer in',there.stock,there.stock+quantity,say('From '+source.name),transfer));
  await checkLow(taken.before,taken.before.stock-quantity);
  res.status(201).json(await findMedicine(m.id));
 });

 app.get('/api/pharmacy/sales',async(_req,res)=>{const actor=actorOf();res.json((await store.list('pharmacySales',tenant)).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))));});

 // Stock and the sale are separate records with no shared transaction: lines are taken one by one and
 // put back if a later line fails. The sale is saved only after every line succeeded.
 /** Validates and saves one sale (taking stock), or throws without saving anything. */
 const makeSale=async(body:any)=>{const actor=actorOf();
  const items=body?.items,patientId=body?.patientId,suggestionId=body?.suggestionId;
  if(!Array.isArray(items)||!items.length||items.length>50)fail('Add between 1 and 50 medicines to the sale.');
  const all=await medicines();
  for(const item of items){
   if(!item||typeof item.medicineId!=='string'||!all.some(m=>m.id===item.medicineId))fail('Choose medicines from the stock list.');
   if(!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>10_000)fail('Each quantity must be a whole number from 1 to 10,000.');
   const type=discountTypeOf(item.discountType);
   if(item.discount!==undefined&&item.discount!==null)(type==='amount'?parseAmountOff:parseDiscount)(item.discount,'Each discount');
   if(Object.keys(item).some(k=>!['medicineId','quantity','discount','discountType'].includes(k)))fail('Each sale line has a medicine, a quantity and an optional discount.');
  }
  if(new Set(items.map((i:any)=>i.medicineId)).size!==items.length)fail('List each medicine once.');
  let patient:Data|undefined;
  if(patientId!==undefined&&patientId!==null&&patientId!==''){
   patient=(await store.list('patients',tenant)).find(p=>p.id===patientId);
   if(!patient)fail('Choose a registered patient or leave the patient empty for a walk-in sale.');
   if(patient.archived)fail('This patient is archived. Restore the patient before making a sale.');
  }
  const suggestion=await pendingSuggestion(store,tenant,suggestionId,'medicines',patient?.id??null);
  type Taken={before:Data;quantity:number;discount:number;discountType:'percent'|'amount'};
  const taken:Taken[]=[];
  const {markup}=await settings();
  // Sold at the sell price (own price, or retail + markup), then the line discount (percent or rupees).
  const unit=(t:{before:Data})=>toPaisa(sellPriceOf(t.before as any,markup));
  const linePaisa=(t:Taken)=>afterDiscount(unit(t)*t.quantity,t.discountType,t.discount,t.before.name);
  try{
   // Each line uses the discount sent with it, or the medicine's default discount (percent).
   for(const item of items){const r=await takeStock(item.medicineId,item.quantity);const typed=item.discount!==undefined&&item.discount!==null;const t:Taken={before:r!.before,quantity:item.quantity,discount:typed?item.discount:r!.before.discount??0,discountType:typed?discountTypeOf(item.discountType):'percent'};taken.push(t);linePaisa(t);}
  }catch(e){for(const t of taken)await putBack(t.before.id,t.quantity);throw e;}
  const id=randomUUID(),at=new Date().toISOString();
  const lines=taken.map(t=>({medicineId:t.before.id,name:t.before.name,strength:t.before.strength,form:t.before.form,retailPrice:t.before.price,unitPrice:toRupees(unit(t)),quantity:t.quantity,discount:t.discount,...(t.discountType==='amount'?{discountType:'amount'}:{}),lineTotal:toRupees(linePaisa(t))}));
  const sale={id,number:'RX-'+id.slice(0,8).toUpperCase(),patientId:patient?.id??null,patientName:patient?.name??null,items:lines,total:toRupees(taken.reduce((s,t)=>s+linePaisa(t),0)),createdAt:at,actor};
  try{await store.add('pharmacySales',tenant,sale);}
  catch(e){for(const t of taken)await putBack(t.before.id,t.quantity);throw e;}
  for(const t of taken)await move(t.before,'Sale',t.before.stock,t.before.stock-t.quantity,'Sale '+sale.number,{saleId:id});
  await completeSuggestion(store,tenant,suggestion,{saleId:id,saleNumber:sale.number},actor);
  for(const t of taken)await checkLow(t.before,t.before.stock-t.quantity);
  return sale;
 };
 app.post('/api/pharmacy/sales',async(req,res)=>{res.status(201).json(await makeSale(req.body));});
 return {makeSale};
}
