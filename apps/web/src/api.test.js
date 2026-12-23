import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {api,clearUnconfirmed,trackUnconfirmed} from './api.js';

const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
let calls,answers;
beforeEach(()=>{
 clearUnconfirmed();trackUnconfirmed(()=>{});calls=[];answers=[];
 vi.stubGlobal('fetch',async(url,init={})=>{calls.push({url,init});const a=answers.shift();if(a instanceof Error)throw a;return typeof a==='function'?a(init):a;});
});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
const lost=()=>new TypeError('Failed to fetch');

describe('messages',()=>{
 it('never shows the browser\'s technical text',async()=>{
  answers=[lost()];const e=await api('patients').catch(x=>x);
  expect(e.network).toBe(true);expect(e.message).toMatch(/could not be reached/);expect(e.message).not.toMatch(/fetch/i);
 });
 it('explains a gateway page instead of printing it',async()=>{
  answers=[new Response('<html>502 Bad Gateway nginx</html>',{status:502,headers:{'content-type':'text/html'}})];
  expect((await api('patients').catch(x=>x)).message).toMatch(/restarting or busy/);
 });
 it('gives up on a silent server and says so',async()=>{
  vi.useFakeTimers();answers=[init=>new Promise((_,no)=>init.signal.addEventListener('abort',()=>no(new DOMException('aborted','AbortError'))))];
  const p=api('patients').catch(x=>x);await vi.advanceTimersByTimeAsync(20_001);const e=await p;
  expect(e.timeout).toBe(true);expect(e.message).toMatch(/too long/);
 });
 it('keeps the server\'s own explanation',async()=>{
  answers=[json({error:'Another medicine already has this barcode.'},409)];
  const e=await api('medicines',{name:'x'}).catch(x=>x);expect(e.status).toBe(409);expect(e.message).toBe('Another medicine already has this barcode.');
 });
});

describe('a save whose answer was lost',()=>{
 it('finds out by itself that it was saved',async()=>{
  answers=[lost(),json({state:'finished',status:201,body:{id:'p1'}})];
  expect(await api('payments',{amount:5})).toEqual({id:'p1'});
  expect(calls).toHaveLength(2);expect(calls[1].url).toBe(`/api/requests/${calls[0].init.headers['X-Idempotency-Key']}/resolve`);
 });
 it('says nothing was saved when the server never got it',async()=>{
  answers=[lost(),json({state:'not-received'})];
  expect((await api('payments',{amount:5}).catch(x=>x)).message).toMatch(/nothing was saved/);
 });
 it('asks what happened before sending again, and does not send twice',async()=>{
  answers=[lost(),lost()];expect((await api('payments',{amount:5}).catch(x=>x)).unconfirmed).toBe(true);
  answers=[json({state:'finished',status:201,body:{id:'p1'}})];
  expect(await api('payments',{amount:5})).toEqual({id:'p1'});
  expect(calls.filter(c=>c.url==='/api/payments')).toHaveLength(1);
 });
 it('sends again with a new key only once the first one is closed',async()=>{
  answers=[lost(),lost()];await api('payments',{amount:5}).catch(()=>{});
  answers=[json({state:'not-received'}),json({id:'p2'},201)];expect(await api('payments',{amount:5})).toEqual({id:'p2'});
  const keys=calls.filter(c=>c.url==='/api/payments').map(c=>c.init.headers['X-Idempotency-Key']);expect(new Set(keys).size).toBe(2);
 });
 it('does not quietly send a changed version after the first one was saved',async()=>{
  answers=[lost(),lost()];await api('payments',{amount:5}).catch(()=>{});
  answers=[json({state:'finished',status:201,body:{id:'p1'}})];
  const e=await api('payments',{amount:7}).catch(x=>x);
  expect(e.savedEarlier).toEqual({id:'p1'});expect(calls.filter(c=>c.url==='/api/payments')).toHaveLength(1);
 });
 it('admits when the server no longer knows, and does not send by itself',async()=>{
  answers=[lost(),lost()];await api('payments',{amount:5}).catch(()=>{});
  answers=[json({state:'unknown'})];expect((await api('payments',{amount:5}).catch(x=>x)).message).toMatch(/no longer tell/);
  expect(calls.filter(c=>c.url==='/api/payments')).toHaveLength(1);
 });
 it('waits while the server is still saving',async()=>{
  answers=[lost(),json({state:'running'})];expect((await api('payments',{amount:5}).catch(x=>x)).unconfirmed).toBe(true);
  answers=[json({state:'running'})];expect((await api('payments',{amount:5}).catch(x=>x)).message).toMatch(/still saving/);
  expect(calls.filter(c=>c.url==='/api/payments')).toHaveLength(1);
 });
});
