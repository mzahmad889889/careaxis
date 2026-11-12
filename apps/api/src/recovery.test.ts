import request from 'supertest';
import {beforeEach,describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore,type Data,type Store} from './store.js';
import {REJECTION_LEASE_MS} from './samples.js';

// A store wrapper that injects a failure, or runs extra steps (pauses, concurrent changes, other
// requests) immediately before or after a chosen write.
type Op='add'|'update';
type Fault={op:Op;kind:string;when:(data:any)=>boolean;action:'fail'|(()=>Promise<void>);phase?:'before'|'after';used?:boolean};
class FaultStore implements Store{
 inner=new MemoryStore();faults:Fault[]=[];
 inject(f:Fault){this.faults.push(f);}
 private take(op:Op,kind:string,data:any){const f=this.faults.find(x=>!x.used&&x.op===op&&x.kind===kind&&x.when(data));if(f)f.used=true;return f;}
 private async run(f:Fault|undefined,phase:'before'|'after'){
  if(!f||(f.phase??'before')!==phase)return;
  if(f.action==='fail')throw new Error('Injected storage failure');
  await f.action();
 }
 list(kind:string,tenant:string){return this.inner.list(kind,tenant);}
 async add(kind:string,tenant:string,data:Data){const f=this.take('add',kind,data);await this.run(f,'before');const r=await this.inner.add(kind,tenant,data);await this.run(f,'after');return r;}
 async update(kind:string,tenant:string,id:string,changes:object,expected?:string){const f=this.take('update',kind,changes);await this.run(f,'before');const r=await this.inner.update(kind,tenant,id,changes,expected);await this.run(f,'after');return r;}
}
const isReplacement=(d:any)=>!!d.replaces;
const isMarker=(d:any)=>d.status==='Rejecting';
const isRejection=(d:any)=>d.status==='Rejected';
const isOrderMove=(d:any)=>d.status==='Ordered';

// Fictional catalog entries, identities and values used only for tests.
let store:FaultStore,app:any,cookie:any;
const reason={category:'Labelling error',reason:'Label applied to the wrong container'};
const api=(method:'get'|'post'|'patch'|'put',path:string,body?:object,a=app,c=cookie)=>{const r=(request(a) as any)[method]('/api/'+path).set('Cookie',c);return body?r.send(body):r;};
const samplesOf=async(orderId:string)=>(await api('get',`orders/${orderId}/samples`)).body;
const getOrder=async(id:string)=>(await store.inner.list('orders','lab-a')).find(o=>o.id===id)!;
const rawSample=async(id:string)=>(await store.inner.list('samples','lab-a')).find(s=>s.id===id);
const setOrder=(id:string,changes:object)=>store.inner.update('orders','lab-a',id,changes);
/** Makes a 'Rejecting' marker look abandoned, as if its request failed longer ago than the lease. */
const ageMarker=(id:string)=>store.inner.update('samples','lab-a',id,{rejectedAt:new Date(Date.now()-REJECTION_LEASE_MS-1000).toISOString()},'Rejecting');

async function signIn(tenant:string){
 const a=createApp(store,{email:`admin@${tenant}.test`,password:'Testing-password-123',tenant});
 const c=(await request(a).post('/api/login').send({email:`admin@${tenant}.test`,password:'Testing-password-123'})).headers['set-cookie'];
 return {a,c};
}
async function collectedOrder(testIds=['tube-a']){
 const patients=(await api('get','patients')).body;
 const pid=patients[0]?.id??(await api('post','patients',{name:'Example Patient',phone:'03001234567',age:30,sex:'Female'})).body.id;
 const order=(await api('post','orders',{patientId:pid,testIds})).body;
 for(const id of order.sampleIds)expect((await api('post',`samples/${id}/collect`,{})).status).toBe(200);
 return order;
}
/** Rejects the first sample with one injected failure and returns what was left behind. */
async function failedRejection(fault:Omit<Fault,'action'>&{action?:Fault['action']},testIds?:string[]){
 const order=await collectedOrder(testIds);
 const id=order.sampleIds[0];
 store.inject({action:'fail',...fault});
 expect((await api('post',`samples/${id}/reject`,reason)).status).toBe(500);
 return {order,id,sample:(await rawSample(id))!};
}

beforeEach(async()=>{
 store=new FaultStore();
 ({a:app,c:cookie}=await signIn('lab-a'));
 for(const [code,sample] of [['tube-a','Demo sample A'],['tube-b','Demo sample B']])
  await api('post','catalog',{code,name:'Demo '+code,department:'Demo',sample,price:100,tat:'1 hour'});
});

describe('partial-write boundaries during rejection',()=>{
 it('changes nothing when writing the rejection marker fails',async()=>{
  const {order,sample}=await failedRejection({op:'update',kind:'samples',when:isMarker});
  expect(sample.status).toBe('Collected');
  expect((await getOrder(order.id)).status).toBe('Collected');
  expect((await api('post',`samples/${sample.id}/reject`,reason)).status).toBe(200);
 });

 for(const [boundary,fault] of [
  ['moving the order back',{op:'update' as Op,kind:'orders',when:isOrderMove}],
  ['marking the sample rejected',{op:'update' as Op,kind:'samples',when:isRejection}],
 ] as const){
  it(`keeps the order from advancing and repairs after the lease when ${boundary} fails`,async()=>{
   const {order,id,sample}=await failedRejection(fault,['tube-a','tube-b']);
   expect(sample).toMatchObject({status:'Rejecting',rejectionCategory:'Labelling error',rejectedBy:'admin@lab-a.test'});
   // The marker counts as not collected: the order cannot be pushed on to results.
   const o=await getOrder(order.id);
   if(o.status==='Ordered')expect((await api('patch','orders/'+order.id,{status:'Collected'})).status).toBe(409);
   else{
    expect((await api('patch','orders/'+order.id,{status:'Processing'})).status).toBe(200);
    expect((await api('put',`orders/${order.id}/results`,{results:[{testId:'tube-a',parameter:'Demo',type:'text',value:'Demo'},{testId:'tube-b',parameter:'Demo',type:'text',value:'Demo'}]})).status).toBe(409);
   }
   expect((await api('post',`samples/${id}/collect`,{})).status).toBe(409);
   expect((await api('post',`samples/${id}/reject`,reason)).status).toBe(409);
   // A repair inside the lease does not overtake a request that may still be running.
   expect((await api('post',`samples/${id}/replacement`,{})).status).toBe(409);

   await ageMarker(id);
   const marked=(await rawSample(id))!;
   const repaired=await api('post',`samples/${id}/replacement`,{});
   expect(repaired.status).toBe(200);
   expect(repaired.body).toMatchObject({created:true,order:{status:'Ordered'}});
   expect(await rawSample(id)).toEqual({...marked,status:'Rejected'});
   expect(repaired.body.replacement).toMatchObject({id:marked.replacedBy,replaces:id,createdAt:marked.rejectedAt,requestedBy:'admin@lab-a.test',restoredBy:'admin@lab-a.test'});
   expect((await samplesOf(order.id)).map((s:any)=>s.status)).toEqual(['Rejected','Pending','Collected']);
   expect((await api('post',`samples/${marked.replacedBy}/collect`,{})).body.order.status).toBe('Collected');
  });
 }

 it('restores a missing replacement exactly once, keeping the original rejection details',async()=>{
  const {order,id,sample}=await failedRejection({op:'add',kind:'samples',when:isReplacement});
  expect(sample.status).toBe('Rejected');
  expect(await rawSample(sample.replacedBy)).toBeUndefined();
  expect((await api('patch','orders/'+order.id,{status:'Collected'})).status).toBe(409);
  const again=await api('post',`samples/${id}/reject`,{category:'Other',reason:'A different reason'});
  expect(again.status).toBe(409);
  expect(again.body.error).toMatch(/replacement .* was not created/i);

  const repaired=await api('post',`samples/${id}/replacement`,{replaces:'SMP-0000000000',createdAt:'2000-01-01'});
  expect(repaired.status).toBe(200);
  expect(repaired.body.created).toBe(true);
  expect(repaired.body.replacement).toMatchObject({id:sample.replacedBy,orderId:order.id,testId:'tube-a',sampleType:'Demo sample A',status:'Pending',attempt:2,replaces:id,createdAt:sample.rejectedAt,requestedBy:'admin@lab-a.test',restoredBy:'admin@lab-a.test'});
  expect(await rawSample(id)).toEqual(sample);

  const repeat=await api('post',`samples/${id}/replacement`,{});
  expect(repeat.body).toMatchObject({created:false,replacement:{id:sample.replacedBy}});
  expect((await samplesOf(order.id)).map((s:any)=>s.status)).toEqual(['Rejected','Pending']);
  expect((await api('post',`samples/${sample.replacedBy}/collect`,{})).body.order.status).toBe('Collected');
 });
});

describe('concurrent retries',()=>{
 it('creates one replacement when repairs of a missing replacement run together',async()=>{
  const {order,id}=await failedRejection({op:'add',kind:'samples',when:isReplacement});
  const responses=await Promise.all([1,2,3].map(()=>api('post',`samples/${id}/replacement`,{})));
  expect(responses.map(r=>r.status)).toEqual([200,200,200]);
  expect(responses.filter(r=>r.body.created)).toHaveLength(1);
  expect((await samplesOf(order.id)).filter((s:any)=>s.replaces===id)).toHaveLength(1);
 });

 it('creates one replacement when repairs of an abandoned marker run together',async()=>{
  const {order,id}=await failedRejection({op:'update',kind:'samples',when:isRejection});
  await ageMarker(id);
  const responses=await Promise.all([1,2,3].map(()=>api('post',`samples/${id}/replacement`,{})));
  expect(responses.map(r=>r.status)).toEqual([200,200,200]);
  expect(responses.filter(r=>r.body.created)).toHaveLength(1);
  expect((await samplesOf(order.id)).map((s:any)=>s.status)).toEqual(['Rejected','Pending']);
  expect((await getOrder(order.id)).history.filter((h:any)=>h.sampleId===id)).toHaveLength(1);
 });

 it('lets a repair and a slow original rejection finish together with one replacement',async()=>{
  const order=await collectedOrder();
  const id=order.sampleIds[0];
  let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});let paused!:()=>void;const reached=new Promise<void>(r=>{paused=r;});
  store.inject({op:'add',kind:'samples',when:isReplacement,action:async()=>{paused();await gate;}});
  const original=api('post',`samples/${id}/reject`,reason).then((r:any)=>r);
  await reached;
  const repair=await api('post',`samples/${id}/replacement`,{});
  expect(repair.body.created).toBe(true);
  release();
  const done=await original;
  expect(done.status).toBe(200);
  expect(done.body.replacement.id).toBe(repair.body.replacement.id);
  expect((await samplesOf(order.id)).filter((s:any)=>s.replaces===id)).toHaveLength(1);
 });
});

describe('interleavings with workflow changes',()=>{
 it('undoes its marker when the order reaches review mid-rejection, and a concurrent repair creates nothing',async()=>{
  const order=await collectedOrder();
  const id=order.sampleIds[0];
  let repairStatus=0;
  // Right after the order is moved back, another actor's stale status change lands (simulated as
  // review), and a repair of the same sample is attempted before the rejection notices.
  store.inject({op:'update',kind:'orders',when:isOrderMove,phase:'after',action:async()=>{
   await setOrder(order.id,{status:'Review'});
   repairStatus=(await api('post',`samples/${id}/replacement`,{})).status;
  }});
  const res=await api('post',`samples/${id}/reject`,reason);
  expect(res.status).toBe(409);
  expect(res.body.error).toMatch(/rejection was undone/);
  expect(repairStatus).toBe(409);
  expect((await rawSample(id))!.status).toBe('Collected');
  expect(await samplesOf(order.id)).toHaveLength(1);
  expect((await getOrder(order.id)).status).toBe('Review');
 });

 it('moves the order back again when a stale status change re-advances it mid-rejection',async()=>{
  const order=await collectedOrder();
  const id=order.sampleIds[0];
  store.inject({op:'update',kind:'orders',when:isOrderMove,phase:'after',action:async()=>{await setOrder(order.id,{status:'Collected'});}});
  const res=await api('post',`samples/${id}/reject`,reason);
  expect(res.status).toBe(200);
  expect(res.body.order.status).toBe('Ordered');
  expect((await getOrder(order.id)).status).toBe('Ordered');
  expect((await samplesOf(order.id)).map((s:any)=>s.status)).toEqual(['Rejected','Pending']);
 });

 it('blocks a status change that checks completeness after the marker is written',async()=>{
  const order=await collectedOrder(['tube-a','tube-b']);
  const id=order.sampleIds[0];
  let patchStatus=0;
  // While the sample is marked, the manual collection step is tried on the moved-back order.
  store.inject({op:'update',kind:'orders',when:isOrderMove,phase:'after',action:async()=>{patchStatus=(await api('patch','orders/'+order.id,{status:'Collected'})).status;}});
  expect((await api('post',`samples/${id}/reject`,reason)).status).toBe(200);
  expect(patchStatus).toBe(409);
  expect((await getOrder(order.id)).status).toBe('Ordered');
 });
});

describe('manual recovery after a late status change',()=>{
 it('returns a processing order to collection when its replacement exists but is not collected',async()=>{
  // State left if a stale results submission landed after a completed rejection, and the results
  // were then returned for correction: the order is processing with an uncollected replacement.
  const order=await collectedOrder();
  const id=order.sampleIds[0];
  const done=await api('post',`samples/${id}/reject`,reason);
  await setOrder(order.id,{status:'Processing'});
  const repaired=await api('post',`samples/${id}/replacement`,{});
  expect(repaired.status).toBe(200);
  expect(repaired.body).toMatchObject({created:false,replacement:{id:done.body.replacement.id},order:{status:'Ordered'}});
  expect((await api('post',`samples/${done.body.replacement.id}/collect`,{})).body.order.status).toBe('Collected');
  // Once the replacement is collected, repair changes nothing.
  const after=await getOrder(order.id);
  expect((await api('post',`samples/${id}/replacement`,{})).body.created).toBe(false);
  expect(await getOrder(order.id)).toEqual(after);
 });
});

describe('workflow locks and isolation',()=>{
 it('never changes review or verified orders through repair',async()=>{
  for(const [status,fault] of [['Review',{op:'add' as Op,kind:'samples',when:isReplacement}],['Verified',{op:'update' as Op,kind:'samples',when:isRejection}]] as const){
   const {order,id}=await failedRejection(fault);
   if((await rawSample(id))!.status==='Rejecting')await ageMarker(id);
   await setOrder(order.id,{status});
   const before={order:await getOrder(order.id),samples:await samplesOf(order.id)};
   expect((await api('post',`samples/${id}/replacement`,{})).status).toBe(409);
   expect(await getOrder(order.id)).toEqual(before.order);
   expect(await samplesOf(order.id)).toEqual(before.samples);
  }
 });

 it('rejects repair requests for unrejected samples, unknown IDs, signed-out users and other organizations',async()=>{
  const order=await collectedOrder();
  expect((await api('post',`samples/${order.sampleIds[0]}/replacement`,{})).status).toBe(409);
  expect((await api('post','samples/SMP-0000000000/replacement',{})).status).toBe(404);
  expect((await api('post','samples/not-an-id/replacement',{})).status).toBe(400);
  expect((await request(app).post(`/api/samples/${order.sampleIds[0]}/replacement`).send({})).status).toBe(401);

  const {id,sample}=await failedRejection({op:'add',kind:'samples',when:isReplacement});
  const other=await signIn('lab-b');
  expect((await api('post',`samples/${id}/replacement`,{},other.a,other.c)).status).toBe(404);
  expect(await rawSample(sample.replacedBy)).toBeUndefined();
 });
});
