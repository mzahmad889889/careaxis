import {describe,expect,it} from 'vitest';
import {RESOURCES,createResources,isFailed,isReady,isStale} from './resources.js';

const ALL=Object.values(RESOURCES).map(r=>r.cap),pathOf=Object.fromEntries(Object.entries(RESOURCES).map(([k,r])=>[r.path,k]));
const setup=answer=>{const r=createResources({fetcher:path=>answer(pathOf[path],path)});return r;};

describe('shared lists',()=>{
 for(const broken of Object.keys(RESOURCES))it(`keeps every other list when ${broken} fails`,async()=>{
  const r=setup(async k=>{if(k===broken)throw new Error('down');return [{id:k}];});
  await r.loadAll(ALL);
  for(const k of Object.keys(RESOURCES)){
   const x=r.get()[k];
   if(k===broken){expect(isFailed(x)).toBe(true);expect(isReady(x)).toBe(false);expect(x.error).toBe('down');}
   else{expect(x.data).toEqual([{id:k}]);expect(isReady(x)).toBe(true);}
  }
 });
 it('only calls a list empty after a confirmed empty answer',async()=>{
  let release;const r=setup(k=>k==='patients'?new Promise(ok=>{release=ok;}):Promise.resolve([]));
  const all=r.loadAll(ALL);
  expect(isReady(r.get().patients)).toBe(false);
  release([]);await all;
  expect(isReady(r.get().patients)).toBe(true);expect(r.get().patients.data).toEqual([]);
 });
 it('retries one list without touching the others',async()=>{
  let up=false;const calls=[];const r=setup(async k=>{calls.push(k);if(k==='medicines'&&!up)throw new Error('down');return [];});
  await r.loadAll(ALL);up=true;calls.length=0;await r.load('medicines');
  expect(calls).toEqual(['medicines']);expect(isReady(r.get().medicines)).toBe(true);expect(r.get().medicines.error).toBe('');
 });
 it('keeps the last good list, marked as out of date, when a refresh fails',async()=>{
  let up=true;const r=setup(async()=>{if(!up)throw new Error('down');return [{id:1}];});
  await r.load('orders');up=false;await r.load('orders');
  expect(isStale(r.get().orders)).toBe(true);expect(r.get().orders.data).toEqual([{id:1}]);
 });
 it('ignores an older answer that arrives late',async()=>{
  const waiting=[];const r=setup(()=>new Promise(ok=>waiting.push(ok)));
  const a=r.load('patients'),b=r.load('patients');
  waiting[1]([{id:'new'}]);await b;waiting[0]([{id:'old'}]);await a;
  expect(r.get().patients.data).toEqual([{id:'new'}]);
 });
 it('loads again when something was saved while the list was on its way',async()=>{
  let n=0,release;const r=setup(()=>++n===1?new Promise(ok=>{release=ok;}):Promise.resolve([{id:'a'},{id:'saved'}]));
  const p=r.load('patients');r.change('patients',l=>[...l,{id:'saved'}]);release([{id:'a'}]);await p;
  expect(n).toBe(2);expect(r.get().patients.data).toHaveLength(2);
 });
 it('drops answers for the previous user after a reset, and asks nothing the role may not see',async()=>{
  let release;const asked=[];const r=setup(k=>{asked.push(k);return new Promise(ok=>{release=ok;});});
  const p=r.load('patients');r.reset();release([{id:'private'}]);await p;
  expect(r.get().patients.data).toEqual([]);
  asked.length=0;r.loadAll(['doctors.view']);expect(asked).toEqual(['doctors']);expect(r.get().patients.denied).toBe(true);
 });
});
