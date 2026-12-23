import type { Express, Request } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { ALL_BRANCHES, MAIN_BRANCH, currentActor, currentBranch, currentUser, runAs, type SessionUser } from './access.js';

// Branches of one workspace. Patients, medicine names and prices, tests and doctors are shared; the
// records below belong to one branch. A record without a branchId belongs to the main branch, so
// everything saved before branches existed stays where it was and nothing had to be converted.
function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const BRANCH_KINDS=new Set(['orders','samples','pharmacySales','visits','charges','dentalBills','payments','expenses','stockMovements','branchStock','suggestions']);
// A doctor follows their own patients in every branch (which patients is checked elsewhere).
const DOCTOR_SHARED=new Set(['orders','samples','suggestions']);
export const branchOf=(record:Data)=>(record.branchId as string|undefined)||MAIN_BRANCH;
export const CHOOSE_BRANCH='Choose a branch first. "All branches" is only for viewing the combined records.';

/** True when the signed-in user may work in this branch. */
export const mayUse=(u:SessionUser,branchId:string)=>u.role==='admin'||(u.branchIds||[MAIN_BRANCH]).includes(branchId);
/** An order without its prices, for people who may see the medical part but not another branch's bills. */
export const withoutPrices=({total,discount,discountType,discountValue,discountBy,discountAt,discountHistory,...o}:Data):Data=>({...o,
 tests:(o.tests||[]).map(({price,...x}:Data)=>x),...(o.packages?{packages:o.packages.map(({price,...x}:Data)=>x)}:{})}) as Data;

/** Limits the branch records of a store to the branch of the current request, and marks new ones with it. */
export function branchStore(inner:Store):Store{
 const view=(kind:string,row:Data)=>{const u=currentUser();return kind==='orders'&&u.role==='doctor'&&!mayUse(u,branchOf(row))?withoutPrices(row):row;};
 return {
  async list(kind,tenant){
   const rows=await inner.list(kind,tenant);
   if(!BRANCH_KINDS.has(kind))return rows;
   const branch=currentBranch(),every=branch===ALL_BRANCHES||(currentUser().role==='doctor'&&DOCTOR_SHARED.has(kind));
   return (every?rows:rows.filter(r=>branchOf(r)===branch)).map(r=>view(kind,r));
  },
  async add(kind,tenant,data){
   if(!BRANCH_KINDS.has(kind))return inner.add(kind,tenant,data);
   const {branchId,...rest}=data,branch=branchId||currentBranch();
   if(branch===ALL_BRANCHES)fail(CHOOSE_BRANCH);
   return inner.add(kind,tenant,(branch===MAIN_BRANCH?rest:{...rest,branchId:branch}) as Data);
  },
  async update(kind,tenant,id,...rest){const row=await inner.update(kind,tenant,id,...rest);return row&&BRANCH_KINDS.has(kind)?view(kind,row):row;},
  remove:(kind,tenant,id)=>inner.remove(kind,tenant,id),
 };
}
/** Reads that must cover every branch: a patient's medical history and checks before deleting. */
export const acrossBranches=<T>(fn:()=>Promise<T>)=>runAs({...currentUser(),branch:ALL_BRANCHES},fn);
export const inBranch=<T>(branchId:string,fn:()=>Promise<T>)=>runAs({...currentUser(),branch:branchId},fn);

// Requests that create something in one branch. They are refused up front in "All branches".
const NEEDS_BRANCH=/^(POST \/api\/(patients|patients\/[^/]+\/(visits|suggestions)|orders|checkout|pharmacy\/sales|expenses|lab-reports|medicines|medicines\/import|medicines\/[^/]+\/transfer)|PUT \/api\/medicines\/[^/]+\/stock|PATCH \/api\/medicines\/[^/]+)$/;

const mainBranch={id:MAIN_BRANCH,name:'Main branch',address:'',phone:''};
/** Every branch of a workspace, the main one first. It exists even when nothing was saved for it. */
export async function branchList(store:Store,tenant:string){
 const saved=await store.list('branches',tenant),show=(b:Data)=>({id:b.id,name:b.name as string,address:(b.address||'') as string,phone:(b.phone||'') as string});
 return [show(saved.find(b=>b.id===MAIN_BRANCH)||mainBranch),...saved.filter(b=>b.id!==MAIN_BRANCH).map(show)];
}

/**
 * The branch a request works in: the one the browser names in X-Branch, checked against the user's own
 * branches, or the user's first branch. /api/me never refuses, so a browser that remembers a branch the
 * user lost is told the right one.
 */
export async function requestBranch(raw:Store,u:SessionUser,req:Request,path:string){
 const wanted=(req.get('x-branch')||'').slice(0,64),own=u.role==='admin'?MAIN_BRANCH:u.branchIds?.[0]||MAIN_BRANCH;
 if(!wanted||wanted===own)return own;
 const ok=wanted===ALL_BRANCHES?u.role==='admin':mayUse(u,wanted)&&(wanted===MAIN_BRANCH||(await raw.list('branches',u.tenant)).some(b=>b.id===wanted));
 if(!ok){if(path==='/api/me')return own;fail('You do not have access to this branch.',403);}
 if(wanted===ALL_BRANCHES&&NEEDS_BRANCH.test(req.method+' '+path))fail(CHOOSE_BRANCH);
 return wanted;
}

/** Checks the branches given to a staff account. */
export async function parseBranchIds(store:Store,tenant:string,v:unknown){
 const known=new Set((await branchList(store,tenant)).map(b=>b.id));
 if(!Array.isArray(v)||!v.length||v.length>known.size||new Set(v).size!==v.length||v.some(id=>!known.has(id)))fail('Choose at least one branch of this clinic.');
 return v as string[];
}

const text=(v:unknown,label:string,min:number,max:number)=>{if((v===undefined||v===null||v==='')&&min===0)return '';if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);return v.trim().replace(/\s+/g,' ');};
const parse=(b:any)=>{
 if(!b||typeof b!=='object')fail('Send the branch details.');
 const unknown=Object.keys(b).filter(k=>!['name','address','phone'].includes(k));
 if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
 return {name:text(b.name,'Branch name',2,60),address:text(b.address,'Address',0,200),phone:text(b.phone,'Phone',0,60)};
};

/** mayAdd: whether the clinic's plan includes more than one branch. */
export function registerBranches(app:Express,store:Store,tenant:string,mayAdd:()=>Promise<boolean>){
 app.get('/api/branches',async(_req,res)=>{res.json(await branchList(store,tenant));});
 const unused=async(name:string,exceptId?:string)=>{if((await branchList(store,tenant)).some(b=>b.id!==exceptId&&b.name.toLowerCase()===name.toLowerCase()))fail('Another branch already has this name.',409);};
 app.post('/api/branches',async(req,res)=>{
  if(!await mayAdd())fail('More than one branch is part of the Premium plan.',403);
  const b=parse(req.body);await unused(b.name);
  if((await branchList(store,tenant)).length>=100)fail('A clinic can have up to 100 branches.');
  res.status(201).json(await store.add('branches',tenant,{id:randomUUID(),...b,createdAt:new Date().toISOString(),createdBy:currentActor()}));
 });
 // A clinic that left the Premium plan keeps its branches and can still correct their details.
 app.patch('/api/branches/:id',async(req,res)=>{
  const id=String(req.params.id),b=parse(req.body);
  if(!(await branchList(store,tenant)).some(x=>x.id===id))fail('Branch not found.',404);
  await unused(b.name,id);
  const changes={...b,updatedAt:new Date().toISOString(),updatedBy:currentActor()};
  let saved=await store.update('branches',tenant,id,changes);
  if(!saved)saved=await store.add('branches',tenant,{id,...changes});
  res.json(saved);
 });
}

// --- Medicine stock per branch --------------------------------------------------------------------
// Names and prices are one shared list. The main branch's quantity, expiry, reorder level and revision
// are on the medicine itself, as before; each other branch has its own record for a medicine it stocks.
export type StockChanges={stock?:number;expiry?:string;reorderLevel?:number};
const stockId=(branch:string,medicineId:string)=>branch+':'+medicineId;
const seenIn=(m:Data,row:Data|undefined)=>({...m,stock:row?.stock??0,expiry:row?.expiry??'',reorderLevel:row?.reorderLevel??m.reorderLevel??0,rev:row?.rev??0}) as Data;
/** Medicines with the stock of each branch in view: one line per medicine, or per medicine and branch in "All branches". */
export async function stockLines(store:Store,tenant:string):Promise<Data[]>{
 const medicines=await store.list('medicines',tenant),branch=currentBranch();
 if(branch===MAIN_BRANCH)return medicines;
 const rows=new Map((await store.list('branchStock',tenant)).map(r=>[r.id,r]));
 if(branch!==ALL_BRANCHES)return medicines.map(m=>seenIn(m,rows.get(stockId(branch,m.id))));
 const others=(await branchList(store,tenant)).filter(b=>b.id!==MAIN_BRANCH);
 return medicines.flatMap(m=>[m,...others.map(b=>({...seenIn(m,rows.get(stockId(b.id,m.id))),branchId:b.id}) as Data)]);
}
/** The medicine list of the branch in view. "All branches" adds the quantities up and keeps them per branch in `stocks`. */
export async function medicineList(store:Store,tenant:string):Promise<Data[]>{
 const lines=await stockLines(store,tenant);
 if(currentBranch()!==ALL_BRANCHES)return lines;
 const out=new Map<string,Data>();
 for(const l of lines){
  const low=l.active&&l.stock<=l.reorderLevel,m=out.get(l.id);
  if(!m){out.set(l.id,{...l,low,stocks:[{branchId:MAIN_BRANCH,stock:l.stock}]});continue;}
  m.stock+=l.stock;m.low=m.low||low;m.expiry=[m.expiry,l.expiry].filter(Boolean).sort()[0]||'';m.stocks.push({branchId:l.branchId,stock:l.stock});
 }
 return [...out.values()];
}
/** Saves the quantity (or expiry and reorder level) in the current branch if nobody changed it since `rev`; null otherwise. */
export async function saveStock(store:Store,tenant:string,m:Data,changes:StockChanges,rev:number,extra:object={}):Promise<Data|null>{
 const branch=currentBranch(),at=new Date().toISOString();
 if(branch===ALL_BRANCHES)fail(CHOOSE_BRANCH);
 if(branch===MAIN_BRANCH)return store.update('medicines',tenant,m.id,{...changes,...extra,rev:rev+1},undefined,rev);
 const id=stockId(branch,m.id),values={...changes,rev:rev+1,updatedAt:at,updatedBy:currentActor()};
 let row=await store.update('branchStock',tenant,id,values,undefined,rev);
 if(!row&&rev===0)try{row=await store.add('branchStock',tenant,{id,medicineId:m.id,stock:0,expiry:'',...values});}catch(e:any){if(e.status!==409)throw e;}
 return row&&seenIn(m,row);
}
