// Isolated browser-test server: in-memory data only. It never loads .env and never opens a database.
// Usage: npx tsx e2e/server.ts <port> <built web folder>
import express from 'express';
import { createApp } from '../apps/api/src/app.js';
import { MemoryStore } from '../apps/api/src/store.js';
import { OWNER } from './fixtures.mjs';
const port=Number(process.argv[2]||4100),web=process.argv[3]||'dist/web';
const app=createApp(new MemoryStore(),{email:OWNER.email,password:OWNER.password,tenant:'e2e',organizationName:'Example Test Clinic',demo:false,builtInStarter:true} as any);
app.use(express.static(web));
app.listen(port,'127.0.0.1',()=>console.log('e2e server ready on '+port));
