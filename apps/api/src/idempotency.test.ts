import {randomUUID} from 'node:crypto';
import request from 'supertest';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional people and amounts used only for tests.
const PW='Testing-password-123';
let app:any,admin:any;
const send=(method:'get'|'post'|'put',path:string,body?:object,key?:string,cookie=admin)=>{let r=(request(app) as any)[method]('/api/'+path).set('Cookie',cookie);if(key)r=r.set('X-Idempotency-Key',key);return body?r.send(body):r;};
const login=async(email:string)=>(await request(app).post('/api/login').send({email,password:PW})).headers['set-cookie'];
const resolve=(key:string,cookie=admin)=>send('post',`requests/${key}/resolve`,{},undefined,cookie);
const patient={name:'Example Patient',age:30,sex:'Female'};

beforeEach(async()=>{app=createApp(new MemoryStore(),{email:'admin@once.test',password:PW,tenant:'once'});admin=await login('admin@once.test');});

describe('requests that were sent twice',()=>{
 it('saves once and gives the same answer again',async()=>{
  const key=randomUUID(),a=await send('post','expenses',{category:'Rent',amount:10,method:'Cash',description:'Example rent',date:new Date().toISOString().slice(0,10)},key),b=await send('post','expenses',{category:'Rent',amount:10,method:'Cash',description:'Example rent',date:new Date().toISOString().slice(0,10)},key);
  expect([a.status,b.status]).toEqual([201,201]);expect(b.body.id).toBe(a.body.id);
  expect((await send('get','expenses')).body).toHaveLength(1);
 });
 it('saves once when both copies arrive together',async()=>{
  const key=randomUUID(),both=await Promise.all([1,2,3].map(()=>send('post','patients',patient,key)));
  expect(new Set(both.map(r=>r.body.id)).size).toBe(1);
  expect((await send('get','patients')).body).toHaveLength(1);
 });
 it('does not take a payment twice',async()=>{
  const doctor=(await send('post','doctors',{name:'Dr Example',fee:1000})).body,p=(await send('post','patients',{...patient,doctorId:doctor.id})).body;
  const key=randomUUID(),body={sourceType:'visit',sourceId:p.visit.id,amount:400,method:'Cash',note:''};
  await send('post','payments',body,key);await send('post','payments',body,key);
  expect((await send('get','payments')).body.map((x:any)=>x.amount)).toEqual([400]);
 });
 it('adds imported stock once',async()=>{
  const body={rows:[{name:'Example Syrup',form:'Syrup',price:100,stock:5}],existing:'add'},key=randomUUID();
  await send('post','medicines/import',body,key);await send('post','medicines/import',body,key);
  expect((await send('get','medicines')).body.find((m:any)=>m.name==='Example Syrup').stock).toBe(5);
 });
 it('refuses a used key with different content',async()=>{
  const key=randomUUID();await send('post','patients',patient,key);
  expect((await send('post','patients',{...patient,name:'Another Example'},key)).status).toBe(409);
  expect((await send('get','patients')).body).toHaveLength(1);
 });
 it('refuses malformed keys and still works without a key',async()=>{
  expect((await send('post','patients',patient,'bad key!')).status).toBe(400);
  expect((await send('post','patients',patient)).status).toBe(201);
 });
});

afterEach(()=>{vi.useRealTimers();});
describe('asking what happened to a request',()=>{
 it('says "unknown", not "not received", once the request has been forgotten',async()=>{
  const key=randomUUID();await send('post','patients',patient,key);
  vi.useFakeTimers({toFake:['Date'],now:Date.now()+2*60*60_000});
  const ask=(k:string,ago:number)=>send('post',`requests/${k}/resolve`,{ago});
  expect((await ask(key,2*60*60_000)).body).toEqual({state:'unknown'});
  expect((await ask(randomUUID(),1000)).body).toEqual({state:'not-received'});
 });
 it('returns the original answer',async()=>{
  const key=randomUUID(),a=await send('post','patients',patient,key),r=await resolve(key);
  expect(r.body).toMatchObject({state:'finished',status:201,body:{id:a.body.id}});
 });
 it('closes a request that never arrived, so a late copy cannot save',async()=>{
  const key=randomUUID();expect((await resolve(key)).body).toEqual({state:'not-received'});
  expect((await send('post','patients',patient,key)).status).toBe(409);
  expect((await send('get','patients')).body).toHaveLength(0);
 });
 it('needs a signed-in user and never shows another user\'s answer',async()=>{
  const key=randomUUID();await send('post','patients',patient,key);
  await send('post','users',{name:'Example Reception',email:'desk@once.test',role:'reception',phone:'',password:PW});
  const other=await login('desk@once.test');
  expect((await resolve(key,other)).body).toEqual({state:'not-received'});
  expect((await request(app).post(`/api/requests/${key}/resolve`).send({})).status).toBe(401);
 });
 it('never shows another workspace\'s answer',async()=>{
  const key=randomUUID();await send('post','patients',patient,key);
  const other=(await request(app).post('/api/signup').send({organizationName:'Other Example Clinic',ownerName:'Example Owner',email:'owner@other.test',phone:'03000000000',password:PW})).headers['set-cookie'];
  expect((await resolve(key,other)).body).toEqual({state:'not-received'});
 });
});

describe('what the browser gets for keeping unfinished forms',()=>{
 it('gives the same person the same key at every sign-in and everyone else another one',async()=>{
  await send('post','users',{name:'Example Reception',email:'desk@once.test',role:'reception',phone:'',password:PW});
  const me=async(c:any)=>(await send('get','me',undefined,undefined,c)).body,one=await me(admin),again=await me(await login('admin@once.test')),desk=await me(await login('desk@once.test'));
  expect(again.draft).toEqual(one.draft);
  expect(desk.draft.key).not.toBe(one.draft.key);expect(desk.draft.scope).not.toBe(one.draft.scope);
  expect(Buffer.from(one.draft.key,'base64')).toHaveLength(32);
 });
 it('says how long the session still lasts',async()=>{
  const {sessionEndsIn}=(await send('get','me')).body;
  expect(sessionEndsIn).toBeGreaterThan(28_700_000);expect(sessionEndsIn).toBeLessThanOrEqual(28_800_000);
 });
});
