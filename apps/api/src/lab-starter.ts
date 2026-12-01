import type { Express } from 'express';
import { randomUUID } from 'node:crypto';
import type { Store, Data } from './store.js';
import { currentTenant } from './access.js';
import { MAX_PRICE, orderableTests } from './catalog.js';
import { builtInStarterOn } from './platform.js';
import { STARTER_TEMPLATES, EXTRA_STARTER_TESTS } from './report-templates.js';

// The standard laboratory test list and packages, loaded once into every workspace. The source list
// has names only: prices stay empty until the clinic sets them, and sample type and turnaround read
// "Not set". No reference limits or other clinical values are stored here.
const NOT_SET='Not set',STARTER_ACTOR='CareAxis starter list';
const TESTS:[string,string,string[]][]=[
 ['cbc','CBC (Complete Blood Count)',['complete blood count']],['stool-re','Stool R/E',[]],['urine-re','Urine R/E',[]],
 ['hbsag-ict','HBsAg (ICT)',[]],['hcv-ict','HCV Antibody (ICT)',[]],['hiv-ict','HIV 1 & 2 Antibodies (ICT)',[]],
 ['h-pylori-stool','H. pylori Stool Antigen',[]],['uric-acid','Uric Acid',[]],['dengue-ns1','Dengue NS1',[]],
 ['dengue-igm-igg','Dengue IgM/IgG',['dengue igg/igm']],['malaria-parasite','Malaria Parasite (MP)',['mp']],
 ['glucose-fbs-rbs','Glucose (FBS/RBS)',[]],['urea','Urea',[]],['creatinine','Creatinine',[]],
 ['crp-latex','CRP Latex (Qualitative)',[]],['crp-quantitative','CRP Quantitative',[]],['alt-sgpt','ALT (SGPT)',['sgpt']],
 ['ast-sgot','AST (SGOT)',['sgot']],['cholesterol','Cholesterol',[]],['triglycerides','Triglycerides',[]],['hba1c','HbA1c',[]],
 ['hdl','HDL',[]],['serum-amylase','Serum Amylase',[]],['anti-hav','Anti-HAV',[]],['bilirubin-total','Total Bilirubin',[]],['bilirubin-direct','Direct Bilirubin',[]],
];
const PACKAGES:[string,string,string[]][]=[
 ['lft','LFT (Liver Function Test)',['bilirubin-total','bilirubin-direct','alt-sgpt','ast-sgot']],
 ['rft','RFT (Renal Function Test)',['urea','creatinine']],
 ['lipid-profile','Lipid Profile',['cholesterol','triglycerides','hdl']],
 ['mp-cbc','MP + CBC',['malaria-parasite','cbc']],
 ['glucose-hba1c','Glucose + HbA1c',['glucose-fbs-rbs','hba1c']],
 ['dengue-ns1-cbc','Dengue NS1 + CBC',['dengue-ns1','cbc']],
 ['dengue-igg-igm-cbc','Dengue IgG/IgM + CBC',['dengue-igm-igg','cbc']],
];
export const STARTER_TEST_COUNT=TESTS.length,STARTER_PACKAGE_COUNT=PACKAGES.length;

function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const norm=(s:unknown)=>String(s).trim().toLowerCase().replace(/\s+/g,' ');
const shortName=(s:string)=>norm(s.replace(/\s*\(.*\)\s*$/,''));
const addOnce=async(store:Store,kind:string,tenant:string,row:Data)=>{try{await store.add(kind,tenant,row);}catch(e:any){if(e.status!==409)throw e;}};

async function load(store:Store,tenant:string){
 if((await store.list('labStarter',tenant)).some(x=>x.id==='v1'))return;
 const catalog=await store.list('catalog',tenant),at=new Date().toISOString(),idOf=new Map<string,string>();
 const byName=new Map<string,string>();for(const c of catalog){byName.set(norm(c.name),c.id);byName.set(shortName(c.name),c.id);}
 for(const [id,name,aliases] of TESTS){
  // A test the clinic already has keeps its own price and details; packages point at it.
  const existing=catalog.find(c=>c.id===id)?.id||[norm(name),shortName(name),...aliases].map(k=>byName.get(k)).find(Boolean);
  if(existing){idOf.set(id,existing);continue;}
  await addOnce(store,'catalog',tenant,{id,name,department:'Laboratory',sample:NOT_SET,price:null,tat:NOT_SET,active:true,createdAt:at,updatedAt:at,updatedBy:STARTER_ACTOR,history:[{at,actor:STARTER_ACTOR,action:'Added from the starter list'}]});
  idOf.set(id,id);
 }
 for(const [id,name,tests] of PACKAGES)await addOnce(store,'labPackages',tenant,{id,name,price:null,testIds:[...new Set(tests.map(x=>idOf.get(x)!))],active:true,createdAt:at,updatedAt:at,updatedBy:STARTER_ACTOR,history:[{at,actor:STARTER_ACTOR,action:'Added from the starter list'}]});
 // Written last, so an interrupted load finishes on the next visit.
 await addOnce(store,'labStarter',tenant,{id:'v1',at});
}
/** Finds a starter test in a workspace: by its code, or by name when the clinic already had it. */
function starterFinder(catalog:Data[]){
 const names2=new Map<string,Data>();for(const c of catalog){names2.set(norm(c.name),c);names2.set(shortName(c.name),c);}
 const all=[...TESTS,...EXTRA_STARTER_TESTS.map(([id,name])=>[id,name,[]] as [string,string,string[]])];
 // A short name (without the bracket part) is used only when no other starter test shares it, so
 // "Malaria Parasite (ICT)" and "Malaria Parasite (MP)" never take each other's template.
 const shortCount=new Map<string,number>();for(const [,name] of all)shortCount.set(shortName(name),(shortCount.get(shortName(name))||0)+1);
 const known=new Map(all.map(([id,name,aliases])=>[id,[norm(name),...aliases.map(norm),...(shortCount.get(shortName(name))===1?[shortName(name)]:[])]]));
 return (id:string)=>catalog.find(c=>c.id===id)||(known.get(id)||[]).map(k=>names2.get(k)).find(Boolean);
}
/**
 * Report templates, once per workspace: adds the few template tests the first list lacked (no price),
 * then gives each starter test its template unless the laboratory already set one. A test the clinic
 * had before the starter list (matched by name) gets the template too.
 */
async function loadTemplates(store:Store,tenant:string){
 if((await store.list('labStarter',tenant)).some(x=>x.id==='templates-v1'))return;
 const at=new Date().toISOString();
 let catalog=await store.list('catalog',tenant);
 // Exact names only: "Malaria Parasite (ICT)" is a different test from "Malaria Parasite (MP)".
 const names=new Set(catalog.map(c=>norm(c.name)));
 for(const [id,name] of EXTRA_STARTER_TESTS){
  if(catalog.some(c=>c.id===id)||names.has(norm(name)))continue;
  await addOnce(store,'catalog',tenant,{id,name,department:'Laboratory',sample:NOT_SET,price:null,tat:NOT_SET,active:true,createdAt:at,updatedAt:at,updatedBy:STARTER_ACTOR,history:[{at,actor:STARTER_ACTOR,action:'Added from the starter list'}]});
 }
 catalog=await store.list('catalog',tenant);
 const find=starterFinder(catalog);
 for(const [id,template] of Object.entries(STARTER_TEMPLATES)){
  const test=find(id);
  if(!test||test.template)continue;
  await store.update('catalog',tenant,test.id,{template,history:[...(test.history||[]),{at,actor:STARTER_ACTOR,action:'Report template added'}]});
 }
 await addOnce(store,'labStarter',tenant,{id:'templates-v1',at});
}
// Profiles as the laboratory's report forms list them: tests in print order, page title and section.
const PROFILES:[string,string,string[],string,string][]=[
 ['lft','LFT (Liver Function Test)',['bilirubin-total','alt-sgpt','ast-sgot'],'Liver Function Tests (LFTs)','LIVER FUNCTION TESTS (LFTs)'],
 ['rft','RFT (Renal Function Test)',['urea','creatinine'],'Renal Function Tests (RFTs)','RENAL FUNCTION TESTS (RFTs)'],
 ['lipid-profile','Lipid Profile',['cholesterol','triglycerides','hdl','ldl'],'Lipid Profile','LIPID PROFILE'],
 ['sbr','Serum Bilirubin (SBR)',['bilirubin-total','bilirubin-direct','bilirubin-indirect'],'Serum Bilirubin (SBR)','SERUM BILIRUBIN (SBR)'],
];
const sameJson=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/**
 * Once per workspace: matches the profiles to the laboratory's report forms. Packages whose tests the
 * clinic changed are left alone; names, prices and active state are always kept. Also clears the
 * quantitative CRP reference an earlier list added without a source, unless the laboratory edited it.
 */
async function loadProfiles(store:Store,tenant:string){
 if((await store.list('labStarter',tenant)).some(x=>x.id==='profiles-v1'))return;
 const at=new Date().toISOString(),catalog=await store.list('catalog',tenant),packages=await store.list('labPackages',tenant),find=starterFinder(catalog);
 for(const [id,name,tests,reportTitle,reportSection] of PROFILES){
  const found=tests.map(x=>find(x)?.id as string|undefined);
  if(found.some(x=>!x))continue;
  const testIds=[...new Set(found as string[])],existing=packages.find(p=>p.id===id);
  if(!existing){
   if(id==='sbr'&&!packages.some(p=>norm(p.name)===norm(name)))await addOnce(store,'labPackages',tenant,{id,name,price:null,testIds,reportTitle,reportSection,active:true,createdAt:at,updatedAt:at,updatedBy:STARTER_ACTOR,history:[{at,actor:STARTER_ACTOR,action:'Added from the starter list'}]});
   continue;
  }
  if((existing.history||[]).some((h:any)=>h.changes?.testIds&&!sameJson(h.changes.testIds.from,h.changes.testIds.to)))continue;
  await store.update('labPackages',tenant,id,{testIds,reportTitle,reportSection,updatedAt:at,updatedBy:STARTER_ACTOR,history:[...(existing.history||[]),{at,actor:STARTER_ACTOR,action:'Matched to the report form'}]});
 }
 const crp=catalog.find(c=>c.id==='crp-quantitative'),old=STARTER_TEMPLATES['crp-quantitative'];
 if(crp?.template&&sameJson(crp.template,{...old,sections:[{...old.sections[0],rows:[{parameter:'C-Reactive Protein (CRP)',reference:'Less than 6',unit:'mg/L'}]}]}))
  await store.update('catalog',tenant,crp.id,{template:old,history:[...(crp.history||[]),{at,actor:STARTER_ACTOR,action:'Unsourced reference value removed from the report template'}]});
 await addOnce(store,'labStarter',tenant,{id:'profiles-v1',at});
}
const inflight=new Map<string,Promise<void>>();
/** Adds the standard tests, packages and report templates to this workspace once; simultaneous first visits share one load. */
export function ensureLabStarter(store:Store,tenant:string):Promise<void>{
 if(!builtInStarterOn())return Promise.resolve();
 const key=currentTenant();let running=inflight.get(key);
 if(!running){running=load(store,tenant).then(()=>loadTemplates(store,tenant)).then(()=>loadProfiles(store,tenant)).finally(()=>inflight.delete(key));inflight.set(key,running);}
 return running;
}

/** Turns chosen tests and packages into order lines. A test inside a chosen package is run and charged once, through the package. */
export async function orderSelection(store:Store,tenant:string,testIds:string[],packageIds:string[],options:{allowUnpriced?:boolean}={}){
 const free=!!options.allowUnpriced,all=await store.list('labPackages',tenant),packages:Data[]=[];
 for(const id of packageIds){
  const p=all.find(x=>x.id===id);
  if(!p)return {error:'Select valid, distinct tests and packages.'};
  if(!p.active)return {error:`This package is inactive: ${p.name}.`};
  if(!free&&!Number.isInteger(p.price))return {error:`Set a price for ${p.name} under Laboratory → Test packages first.`};
  if(!p.testIds?.length)return {error:`${p.name} has no tests.`};
  packages.push(p);
 }
 const packageOf=new Map<string,Data>();for(const p of packages)for(const id of p.testIds)if(!packageOf.has(id))packageOf.set(id,p);
 const ids=[...new Set([...packageOf.keys(),...testIds])];
 if(ids.length>40)return {error:'An order can have up to 40 tests.'};
 const resolved=await orderableTests(store,tenant,ids);
 if(!resolved.tests)return {error:resolved.error};
 const unpriced=resolved.tests.filter(x=>!packageOf.has(x.id as string)&&!Number.isInteger(x.price)).map(x=>x.name);
 if(unpriced.length&&!free)return {error:`Set a price under Laboratory → Manage tests first: ${unpriced.join(', ')}.`};
 const tests=resolved.tests.map(x=>{const p=packageOf.get(x.id as string);return p?{...x,price:0,packageId:p.id,packageName:p.name}:{...x,price:x.price??0};}) as Record<string,any>[];
 const lines=packages.map(p=>({id:p.id,name:p.name,price:(p.price??0) as number,testIds:p.testIds as string[],...(p.reportTitle?{reportTitle:p.reportTitle as string,reportSection:(p.reportSection||'') as string}:{})}));
 const unpricedNames=[...unpriced,...packages.filter(p=>!Number.isInteger(p.price)).map(p=>p.name)] as string[];
 return {tests,packages:lines,unpriced:unpricedNames,total:tests.reduce((s,x)=>s+x.price,0)+lines.reduce((s,p)=>s+p.price,0)};
}

const EDITABLE=['name','price','testIds','active'];
const parseName=(v:unknown)=>{if(typeof v!=='string'||v.trim().length<2||v.trim().length>100)fail('Package name must be 2–100 characters.');return v.trim();};
const parsePrice=(v:unknown)=>{if(v===null)return null;if(typeof v!=='number'||!Number.isInteger(v)||v<1||v>MAX_PRICE)fail(`Price must be a whole number of rupees from 1 to ${MAX_PRICE.toLocaleString('en-US')}.`);return v;};
const parseTests=(v:unknown,catalog:Data[])=>{
 if(!Array.isArray(v)||!v.length||v.length>20||new Set(v).size!==v.length||v.some(x=>typeof x!=='string'||!catalog.some(c=>c.id===x)))fail('Choose 1–20 different tests from the list.');
 return v as string[];
};

export function registerLabPackages(app:Express,store:Store,tenant:string,actorOf:()=>string){
 // Any catalog, package or order request first makes sure the starter list is in this workspace.
 const ensure=(_req:unknown,_res:unknown,next:(e?:unknown)=>void)=>{ensureLabStarter(store,tenant).then(()=>next(),next);};
 app.use(['/api/catalog','/api/lab-packages'],ensure);app.post(['/api/orders','/api/lab-reports'],ensure);
 app.get('/api/lab-packages',async(_req,res)=>{
  res.json((await store.list('labPackages',tenant)).sort((a,b)=>String(a.name).localeCompare(String(b.name))));
 });
 app.post('/api/lab-packages',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{},unknown=Object.keys(b).filter(k=>!EDITABLE.includes(k)||k==='active');
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const name=parseName(b.name),price=parsePrice(b.price??null),testIds=parseTests(b.testIds,await store.list('catalog',tenant));
  if((await store.list('labPackages',tenant)).some(p=>norm(p.name)===norm(name)))fail('A package with this name already exists.',409);
  const at=new Date().toISOString(),actor=actorOf();
  res.status(201).json(await store.add('labPackages',tenant,{id:randomUUID(),name,price,testIds,active:true,createdAt:at,updatedAt:at,updatedBy:actor,history:[{at,actor,action:'Created'}]}));
 });
 app.patch('/api/lab-packages/:id',async(req,res)=>{
  const b=req.body&&typeof req.body==='object'?req.body:{},keys=Object.keys(b);
  if(!keys.length)fail('Send at least one field to change.');
  const unknown=keys.filter(k=>!EDITABLE.includes(k));if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const all=await store.list('labPackages',tenant),pack=all.find(p=>p.id===String(req.params.id));
  if(!pack)fail('Package not found.',404);
  const values:Record<string,unknown>={};
  if('name' in b){values.name=parseName(b.name);if(all.some(p=>p.id!==pack.id&&norm(p.name)===norm(values.name)))fail('A package with this name already exists.',409);}
  if('price' in b)values.price=parsePrice(b.price);
  if('testIds' in b)values.testIds=parseTests(b.testIds,await store.list('catalog',tenant));
  if('active' in b){if(typeof b.active!=='boolean')fail('Active must be true or false.');values.active=b.active;}
  const at=new Date().toISOString(),actor=actorOf(),changes=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,{from:pack[k]??null,to:v}]));
  res.json(await store.update('labPackages',tenant,pack.id,{...values,updatedAt:at,updatedBy:actor,history:[...(pack.history||[]),{at,actor,changes}]}));
 });
}
