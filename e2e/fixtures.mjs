// Synthetic accounts and records for the in-memory browser-test server. Nothing here is real.
import {createHmac} from 'node:crypto';
import {spawn} from 'node:child_process';
export const OWNER={email:'owner@example.test',password:'E2e-owner-pass-2026'};
export const STAFF_PASSWORD='E2e-staff-pass-2026';
export let BASE='';
let child=null;
/** Starts a fresh in-memory server for this run and resolves when it is listening. */
export async function startServer(web=process.env.E2E_WEB||'dist/web'){
 const port=4200+Math.floor(Math.random()*600);BASE='http://127.0.0.1:'+port;
 child=spawn(process.execPath,['--import','tsx','e2e/server.ts',String(port),web],{stdio:['ignore','pipe','inherit']});
 await new Promise((ok,no)=>{child.stdout.on('data',d=>/ready/.test(String(d))&&ok());child.on('exit',c=>no(new Error('server exited '+c)));});
 return BASE;
}
export const stopServer=()=>{child?.removeAllListeners('exit');child?.kill();};
process.on('exit',stopServer);
// A stuck browser or a sleeping computer must not leave the run hanging.
setTimeout(()=>{console.error('Run stopped after 110 seconds.');process.exit(2);},110_000).unref();
export class Client{
 constructor(){this.cookies={};this.branch='';}
 async call(path,body,method='POST'){
  const r=await fetch(BASE+'/api/'+path,{method:body!==undefined?method:method==='POST'?'GET':method,headers:{'Content-Type':'application/json',...(this.branch?{'X-Branch':this.branch}:{}),cookie:Object.entries(this.cookies).map(([k,v])=>k+'='+v).join('; ')},body:body===undefined?undefined:JSON.stringify(body)});
  for(const c of r.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');this.cookies[k]=v;}
  const data=await r.json().catch(()=>null);
  if(!r.ok)throw Object.assign(new Error(`${path}: ${r.status} ${data?.error}`),{status:r.status});
  return data;
 }
}
const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret){
 let bits=0,value=0;const out=[];for(const c of secret){value=(value<<5)|B32.indexOf(c);bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}
 const msg=Buffer.alloc(8);msg.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const h=createHmac('sha1',Buffer.from(out)).update(msg).digest(),o=h[h.length-1]&15;
 return String((h.readUInt32BE(o)&0x7fffffff)%1e6).padStart(6,'0');
}
/** Seeds the server through its public API. Returns signed-in clients and ids. */
export async function seed(){
 const a=new Client();await a.call('login',OWNER);
 const dentist=await a.call('doctors',{name:'Dr. Sample Dentist',specialty:'Dentist',phone:'',fee:1500});
 const gp=await a.call('doctors',{name:'Dr. Sample Physician',specialty:'General Medicine',phone:'',fee:1000});
 const people=[];
 for(let i=1;i<=6;i++)people.push(await a.call('patients',{name:`Synthetic Patient ${['One','Two','Three','Four','Five','Six'][i-1]}`,sex:i%2?'Female':'Male',ageYears:20+i,phone:'0300000000'+i,doctorId:i===1?dentist.id:gp.id}));
 await a.call('dental/treatments');
 const catalog=await a.call('catalog');
 const priced=[];
 for(const x of catalog.slice(0,5))priced.push(await a.call('catalog/'+x.id,{price:500},'PATCH'));
 const orders=[];
 for(const p of people.slice(0,3))orders.push(await a.call('orders',{patientId:p.id,testIds:[priced[0].id,priced[1].id],packageIds:[]}));
 const meds=await a.call('medicines');
 for(const m of meds.slice(0,6))await a.call(`medicines/${m.id}/stock`,{quantity:40,reason:'e2e stock'},'PUT').catch(e=>{seed.stockError=e.message;});
 for(const p of people.slice(0,2))await a.call(`patients/${p.id}/suggestions`,{testIds:[priced[0].id],medicines:[{medicineId:meds[0].id,quantity:2,instructions:'Synthetic instruction text only'}],note:'Synthetic note'});
 const users={};
 for(const role of ['reception','lab','doctor','pharmacy','accounts']){users[role]=`${role}@example.test`;await a.call('users',{name:`Sample ${role}`,email:users[role],role,phone:'',password:STAFF_PASSWORD});}
 await a.call('expenses',{category:'Supplies',amount:1200,method:'Cash',description:'Synthetic supplies',date:new Date().toISOString().slice(0,10)}).catch(e=>{seed.expenseError=e.message;});
 const s=new Client();const l=await s.call('superadmin/login',OWNER);await s.call('superadmin/verify',{token:l.token,code:totp(l.secret)});
 await s.call('superadmin/settings',{trialDays:14,signupOpen:true,paymentInstructions:'Synthetic instructions',plans:[{id:'basic',name:'Basic plan',price:5000,description:'Synthetic plan'},{id:'plus',name:'Plus plan',price:9000,description:'Synthetic plan'}]},'PUT');
 for(const [i,n] of ['Northside Example Diagnostic Laboratory','Example Dental'].entries())await new Client().call('signup',{organizationName:n,ownerName:'Sample Owner',email:`clinic${i}@example.test`,phone:'03000000099',password:STAFF_PASSWORD,city:'Example City',...(i===0?{payment:{planId:'basic',method:'Bank transfer',amount:5000,reference:'SYNTHETIC-REFERENCE-0001'}}:{})});
 // E2E_BRANCHES=1 repeats a run for a clinic with several branches (long names on purpose).
 let branch=null;
 if(process.env.E2E_BRANCHES){
  branch=await a.call('branches',{name:'Synthetic Second Branch, University Road',address:'Synthetic Road 12, Example City',phone:'0300-0000012'});
  a.branch=branch.id;await a.call(`medicines/${meds[0].id}/stock`,{quantity:15,reason:'e2e stock'},'PUT');await a.call('orders',{patientId:people[0].id,testIds:[priced[2].id],packageIds:[]});a.branch='';
 }
 return {branch,admin:a,superadmin:s,people,orders,dentist,gp,meds,priced,users};
}
export const SCREENS=['overview','patients','patients/new','patients/analytics','patients/suggestions','clinic/doctors','clinic/doctors/new','lab/orders','lab/report','lab/new','lab/suggested','lab/reports','lab/tests','lab/packages','dental/treatments','dental/treatments/new','pharmacy/stock','pharmacy/sell','pharmacy/suggested','pharmacy/sales','pharmacy/import','accounting/summary','accounting/payments','accounting/expenses','admin/users','admin/users/new','settings'];
export const WIDTHS=[320,360,375,390,414,768,820,1024,1280,1366,1440,1920];
