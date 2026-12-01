import type { Express } from 'express';
import type { Store, Data } from './store.js';
import { parseTemplate } from './report-templates.js';

// Fictional entries seeded only in demo mode. Prices are illustrative operational
// figures, not real tariffs; no clinical reference values are stored in the catalog.
export const demoCatalog=[
 {id:'cbc',name:'Complete Blood Count',department:'Hematology',sample:'EDTA blood',price:800,tat:'6 hours'},
 {id:'glucose',name:'Fasting Blood Glucose',department:'Biochemistry',sample:'Fluoride blood',price:350,tat:'4 hours'},
 {id:'lft',name:'Liver Function Panel',department:'Biochemistry',sample:'Serum',price:1500,tat:'12 hours'},
 {id:'thyroid',name:'Thyroid Profile',department:'Immunology',sample:'Serum',price:2400,tat:'24 hours'}
];

export const MAX_PRICE=1_000_000;
const EDITABLE=['name','department','sample','price','tat','active','template'] as const;
type Field=typeof EDITABLE[number];
// Only these fields are copied into an order, so later catalog edits never alter it. The report
// template is copied too, so an order's report keeps the rows it was ordered with.
const SNAPSHOT=['id','name','department','sample','price','tat','template'] as const;

function fail(message:string,status=400):never{throw Object.assign(new Error(message),{status});}
const text=(v:unknown,label:string,min:number,max:number)=>{
 if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(`${label} must be ${min}–${max} characters.`);
 return v.trim();
};
const validators:Record<Field,(v:unknown)=>unknown>={
 name:v=>text(v,'Test name',2,100),
 department:v=>text(v,'Department',2,60),
 sample:v=>text(v,'Sample type',2,60),
 tat:v=>text(v,'Turnaround time',1,40),
 price:v=>{if(typeof v!=='number'||!Number.isInteger(v)||v<1||v>MAX_PRICE)fail(`Price must be a whole number of rupees from 1 to ${MAX_PRICE.toLocaleString('en-US')}.`);return v;},
 active:v=>{if(typeof v!=='boolean')fail('Active must be true or false.');return v;},
 template:v=>parseTemplate(v),
};
function normalizeCode(v:unknown){
 const code=typeof v==='string'?v.trim().toLowerCase():'';
 if(!/^[a-z0-9][a-z0-9-]{1,39}$/.test(code))fail('Code must be 2–40 lowercase letters, numbers or hyphens, starting with a letter or number.');
 return code;
}
const sameName=(a:string,b:string)=>a.trim().toLowerCase()===b.trim().toLowerCase();
const byName=(a:Data,b:Data)=>String(a.name).localeCompare(String(b.name));

export function snapshotOf(test:Data){return Object.fromEntries(SNAPSHOT.map(k=>[k,test[k]]));}

/** Resolves order test ids against the tenant's catalog; inactive tests cannot be ordered. */
export async function orderableTests(store:Store,tenant:string,testIds:string[]){
 const catalog=await store.list('catalog',tenant);
 const tests=testIds.map(id=>catalog.find(t=>t.id===id));
 if(tests.some(t=>!t))return {error:'Select an existing patient and valid, distinct tests.'};
 const inactive=tests.filter(t=>!t!.active).map(t=>t!.name);
 if(inactive.length)return {error:`These tests are inactive and cannot be ordered: ${inactive.join(', ')}.`};
 return {tests:tests.map(t=>snapshotOf(t!))};
}

export function registerCatalog(app:Express,store:Store,tenant:string,actorOf:()=>string){
 app.get('/api/catalog',async(_req,res)=>{const actor=actorOf();res.json((await store.list('catalog',tenant)).sort(byName));});

 app.post('/api/catalog',async(req,res)=>{const actor=actorOf();
  const body=req.body&&typeof req.body==='object'?req.body:{};
  const unknown=Object.keys(body).filter(k=>k!=='code'&&!(EDITABLE as readonly string[]).includes(k));
  if(unknown.length)fail(`Unknown fields: ${unknown.join(', ')}.`);
  const id=normalizeCode(body.code);
  const fields=Object.fromEntries((['name','department','sample','price','tat'] as const).map(k=>[k,validators[k](body[k])]));
  const active=body.active===undefined?true:validators.active(body.active);
  if(body.template!==undefined)(fields as Record<string,unknown>).template=validators.template(body.template);
  const existing=await store.list('catalog',tenant);
  if(existing.some(t=>t.id===id))fail('A test with this code already exists. Codes cannot be reused.',409);
  if(existing.some(t=>sameName(t.name,fields.name as string)))fail('A test with this name already exists.',409);
  const at=new Date().toISOString();
  try{res.status(201).json(await store.add('catalog',tenant,{id,...fields,active,createdAt:at,updatedAt:at,updatedBy:actor,history:[{at,actor,action:'Created'}]}));}
  catch(e:any){if(e.status===409)fail('A test with this code already exists. Codes cannot be reused.',409);throw e;}
 });

 app.patch('/api/catalog/:id',async(req,res)=>{const actor=actorOf();
  const body=req.body&&typeof req.body==='object'?req.body:{};
  const keys=Object.keys(body);
  if(!keys.length)fail('Send at least one field to change.');
  const unknown=keys.filter(k=>!(EDITABLE as readonly string[]).includes(k));
  if(unknown.length)fail(keys.some(k=>k==='code'||k==='id')?'Test codes cannot be changed. Deactivate this test and add a new one instead.':`Unknown fields: ${unknown.join(', ')}.`);
  const values=Object.fromEntries(keys.map(k=>[k,validators[k as Field](body[k])]));
  const catalog=await store.list('catalog',tenant),test=catalog.find(t=>t.id===String(req.params.id));
  if(!test)fail('Test not found.',404);
  if(typeof values.name==='string'&&catalog.some(t=>t.id!==test.id&&sameName(t.name,values.name as string)))fail('A test with this name already exists.',409);
  // A template change is logged by name only; its rows are kept on the test itself.
  const changes=Object.fromEntries(Object.entries(values).filter(([k,v])=>JSON.stringify(test[k]??null)!==JSON.stringify(v)).map(([k,v])=>[k,k==='template'?{from:test.template?'set':'none',to:v?'updated':'removed'}:{from:test[k],to:v}]));
  if(!Object.keys(changes).length){res.json(test);return;}
  const at=new Date().toISOString();
  const updated=await store.update('catalog',tenant,test.id,{...values,updatedAt:at,updatedBy:actor,history:[...(test.history||[]),{at,actor,changes}]});
  if(!updated)fail('Test not found.',404);
  res.json(updated);
 });
}
