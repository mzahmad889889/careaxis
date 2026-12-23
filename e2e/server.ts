// Isolated browser-test server. It never loads .env. Data is in memory, or, when E2E_MONGO is a local server such as
// mongodb://127.0.0.1:27017, in a new test database there.
// Usage: npx tsx e2e/server.ts <port> <built web folder>
import express from 'express';
import { createApp } from '../apps/api/src/app.js';
import { MemoryStore,connectStore } from '../apps/api/src/store.js';
import { OWNER } from './fixtures.mjs';
const port=Number(process.argv[2]||4100),web=process.argv[3]||'dist/web';
const mongo=process.env.E2E_MONGO||'';
if(mongo&&!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+$/.test(mongo))throw new Error('E2E_MONGO must be a local server without a database name.');
const store=mongo?await connectStore(mongo+'/careaxis-e2e-'+Date.now()+'-'+port):new MemoryStore();
const app=createApp(store,{email:OWNER.email,password:OWNER.password,tenant:'e2e',organizationName:'Example Test Clinic',demo:false,builtInStarter:true} as any);
app.use(express.static(web));
app.listen(port,'127.0.0.1',()=>console.log('e2e server ready on '+port));
