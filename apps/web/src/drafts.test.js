import {beforeEach,describe,expect,it} from 'vitest';
import {createDrafts,DRAFT_TTL} from './drafts.js';

const storageOf=()=>{const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),dump:()=>[...m].flat().join('\n')};};
const keyOf=n=>Buffer.alloc(32,n).toString('base64');
const ONE={scope:'user-one',key:keyOf(1)},TWO={scope:'user-two',key:keyOf(2)};
let storage,clock,drafts;
beforeEach(async()=>{storage=storageOf();clock=1_000_000;drafts=createDrafts({storage,now:()=>clock});await drafts.open(ONE);});

describe('unfinished forms',()=>{
 it('come back for the same user after signing in again',async()=>{
  await drafts.save('patient:new',{name:'Example Patient'});drafts.lock();
  expect(await drafts.load('patient:new')).toBeNull();
  await drafts.open(ONE);expect((await drafts.load('patient:new')).data).toEqual({name:'Example Patient'});
 });
 it('are never stored as readable text',async()=>{
  await drafts.save('patient:new',{name:'Example Patient',phone:'03001234567'});
  expect(storage.length).toBe(1);expect(storage.dump()).not.toMatch(/Example|0300/);
 });
 it('are deleted, not shown, when someone else signs in',async()=>{
  await drafts.save('patient:new',{name:'Example Patient'});drafts.lock();
  await drafts.open(TWO);expect(await drafts.load('patient:new')).toBeNull();expect(storage.length).toBe(0);
  await drafts.open(ONE);expect(await drafts.load('patient:new')).toBeNull();
 });
 it('cannot be read with another key or under another name',async()=>{
  await drafts.save('a',{x:1});const [k,v]=[storage.key(0),storage.getItem(storage.key(0))];
  storage.setItem(k.replace(/a$/,'b'),v);expect(await drafts.load('b')).toBeNull();
  const other=createDrafts({storage,now:()=>clock});await other.open({scope:ONE.scope,key:keyOf(9)});expect(await other.load('a')).toBeNull();
 });
 it('end after the time limit',async()=>{
  await drafts.save('a',{x:1});clock+=DRAFT_TTL+1;expect(await drafts.load('a')).toBeNull();expect(storage.length).toBe(0);
 });
 it('are removed after saving and all of them on sign-out',async()=>{
  await drafts.save('a',{x:1});await drafts.save('b',{x:2});drafts.remove('a');
  expect(await drafts.load('a')).toBeNull();expect((await drafts.load('b')).data).toEqual({x:2});
  drafts.setResume(['b']);drafts.forget();expect(storage.length).toBe(0);
 });
 it('do not come back when the form is saved while a draft is still being written',async()=>{
  const writing=drafts.save('a',{x:1});drafts.remove('a');await writing;expect(storage.length).toBe(0);
 });
 it('stay in memory only when the browser offers no encryption',async()=>{
  const plain=createDrafts({storage,crypto:{},now:()=>clock});await plain.open(ONE);await plain.save('a',{x:1});
  expect(storage.length).toBe(0);expect((await plain.load('a')).data).toEqual({x:1});
 });
 it('reopen only for the user who had them open',async()=>{
  drafts.setResume(['expense:new']);drafts.lock();expect(drafts.listResume()).toEqual([]);
  await drafts.open(ONE);expect(drafts.takeResume('expense:new')).toBe(true);expect(drafts.takeResume('expense:new')).toBe(false);
  drafts.setResume(['expense:new']);await drafts.open(TWO);expect(drafts.listResume()).toEqual([]);
 });
});
