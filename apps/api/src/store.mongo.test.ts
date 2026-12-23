// The real MongoDB store. Runs only when MONGO_TEST_URI points to a local test server, for example
// mongodb://127.0.0.1:27017. It makes its own database and removes it afterwards.
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
import {connectStore,type Store} from './store.js';
const uri=process.env.MONGO_TEST_URI||'',local=/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/?$/.test(uri);
if(uri&&!local)throw new Error('MONGO_TEST_URI must be a local server without a database name.');
describe.skipIf(!local)('MongoStore',()=>{
 let store:Store;
 beforeAll(async()=>{store=await connectStore(uri.replace(/\/?$/,'/careaxis-test-'+randomUUID()));});
 afterAll(async()=>{await mongoose.connection.dropDatabase();await mongoose.disconnect();});
 it('adds, lists per tenant and returns the changed record',async()=>{
  await store.add('patients','a',{id:'1',name:'Synthetic',tags:[{x:1}],empty:{},none:null});// an empty object is not stored
  await store.add('patients','b',{id:'1',name:'Other clinic'});
  expect(await store.list('patients','a')).toEqual([{id:'1',name:'Synthetic',tags:[{x:1}],none:null}]);
  expect(await store.update('patients','a','1',{name:'Changed',nested:{y:2}})).toMatchObject({name:'Changed',nested:{y:2},tags:[{x:1}]});
  expect((await store.list('patients','b'))[0].name).toBe('Other clinic');
  expect(await store.update('patients','a','missing',{name:'x'})).toBeNull();
 });
 it('refuses duplicates by id and by duplicate key, also when they arrive together',async()=>{
  await store.add('k','a',{id:'1',dedupe:'same'});
  await expect(store.add('k','a',{id:'1'})).rejects.toMatchObject({status:409});
  await expect(store.add('k','a',{id:'2',dedupe:'same'})).rejects.toMatchObject({status:409});
  await store.add('k','b',{id:'2',dedupe:'same'});await store.add('k','a',{id:'3'});await store.add('k','a',{id:'4'});
  const all=await Promise.allSettled(Array.from({length:10},(_,i)=>store.add('k','a',{id:'p'+i,dedupe:'together'})));
  expect(all.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  await expect(store.update('k','a','3',{dedupe:'same'})).rejects.toMatchObject({status:409});
  await store.update('k','a','1',{dedupe:null});await store.add('k','a',{id:'5',dedupe:'same'});
 });
 it('applies an update only to the expected status and revision, once',async()=>{
  await store.add('o','a',{id:'1',status:'Ordered'});
  expect(await store.update('o','a','1',{status:'X'},'Collected')).toBeNull();
  const all=await Promise.all(Array.from({length:10},()=>store.update('o','a','1',{rev:1},'Ordered',0)));
  expect(all.filter(Boolean)).toHaveLength(1);
  expect(await store.update('o','a','1',{rev:2},undefined,1)).toMatchObject({rev:2});
 });
 it('lists records in the order they were added',async()=>{
  const ids=['m','z','a','q','b'];for(const id of ids)await store.add('seq','a',{id});await store.update('seq','a','z',{changed:true});
  expect((await store.list('seq','a')).map(x=>x.id)).toEqual(ids);
 });
 it('removes one record of one tenant',async()=>{
  await store.add('r','a',{id:'1'});await store.add('r','b',{id:'1'});
  expect(await store.remove('r','a','1')).toBe(true);expect(await store.remove('r','a','1')).toBe(false);
  expect(await store.list('r','b')).toHaveLength(1);
 });
});
