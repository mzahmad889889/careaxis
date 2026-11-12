import 'dotenv/config';
import { createApp } from './app.js';
import { MemoryStore,connectStore } from './store.js';
import { demoCatalog } from './catalog.js';
const demo=process.env.DEMO_MODE==='true';
if(!demo&&(!process.env.MONGODB_URI||!process.env.ADMIN_EMAIL||!process.env.ADMIN_PASSWORD))throw new Error('Set MONGODB_URI, ADMIN_EMAIL and ADMIN_PASSWORD, or DEMO_MODE=true for fictional local testing.');
if(demo&&process.env.NODE_ENV==='production')throw new Error('Demo mode cannot run in production.');
const store=demo?new MemoryStore():await connectStore(process.env.MONGODB_URI!);
if(demo)await store.add('patients','demo',{id:'demo-patient',mrn:'CA-DEMO001',name:'Demo Patient',phone:'03000000000',age:30,sex:'Female',createdAt:new Date().toISOString()});
if(demo){const at=new Date().toISOString();for(const test of demoCatalog)await store.add('catalog','demo',{...test,active:true,createdAt:at,updatedAt:at,updatedBy:'demo seed',history:[{at,actor:'demo seed',action:'Created'}]});}
const port=Number(process.env.PORT||4000);
createApp(store,{email:demo?'demo@careaxis.local':process.env.ADMIN_EMAIL!,password:demo?'CareAxis-demo-2026':process.env.ADMIN_PASSWORD!,tenant:demo?'demo':process.env.ORGANIZATION_ID||'primary',demo,organizationName:process.env.ORGANIZATION_NAME}).listen(port,'127.0.0.1',()=>console.log(`CareAxis API: http://127.0.0.1:${port}`+(demo?' — temporary demo data':'')));
