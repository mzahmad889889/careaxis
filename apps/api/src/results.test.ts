import request from 'supertest';
import {expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

async function setup(status='Processing') {
 const store=new MemoryStore();
 await store.add('orders','a',{id:'order-1',status,tests:[{id:'cbc',name:'CBC'}],history:[]});
 const app=createApp(store,{email:'a@example.test',password:'test-password',tenant:'a'});
 const login=await request(app).post('/api/login').send({email:'a@example.test',password:'test-password'});
 return {app,store,cookie:login.headers['set-cookie']};
}
// Fictional test values only; they carry no clinical meaning.
const results=[{testId:'cbc',parameter:'Demo measurement',type:'numeric',value:12,unit:'demo units',low:2,high:10}];
const submit=(app:any,cookie:any,rows:unknown,id='order-1')=>request(app).put(`/api/orders/${id}/results`).set('Cookie',cookie).send({results:rows});
const verify=(app:any,cookie:any,id='order-1')=>request(app).post(`/api/orders/${id}/verify`).set('Cookie',cookie).send({});
const sendBack=(app:any,cookie:any,body:unknown,id='order-1')=>request(app).post(`/api/orders/${id}/return`).set('Cookie',cookie).send(body as object);

it('requires processing, validates results, calculates flags and locks verified results',async()=>{
 const {app,cookie}=await setup();
 expect((await verify(app,cookie)).status).toBe(409);
 const saved=await submit(app,cookie,results);
 expect(saved.status).toBe(200);expect(saved.body.status).toBe('Review');expect(saved.body.results[0].flag).toBe('High');
 const verified=await verify(app,cookie);
 expect(verified.status).toBe(200);expect(verified.body.status).toBe('Verified');expect(verified.body.verifiedBy).toBe('a@example.test');
 expect(verified.body.results[0].flag).toBe('High');
 expect((await submit(app,cookie,results)).status).toBe(409);
 expect((await verify(app,cookie)).status).toBe(409);
 expect((await sendBack(app,cookie,{reason:'Late correction'})).status).toBe(409);
});

it('rejects early, incomplete, malformed and foreign-order result entry',async()=>{
 const {app,cookie,store}=await setup('Ordered');
 expect((await submit(app,cookie,results)).status).toBe(409);
 await store.update('orders','a','order-1',{status:'Processing'});
 const base=results[0];
 const invalid=[
  [],
  [{...base,value:''}],
  [{...base,value:'12'}],
  [{...base,low:20}],
  [{...base,low:''}],
  [{...base,high:'10'}],
  [{...base,testId:'other'}],
  [base,base],
  [{...base,type:undefined}],
  [{...base,type:'other'}],
  [{...base,parameter:'  '}],
  [{...base,unit:'x'.repeat(41)}],
  [{...base,unit:5}],
  [{testId:'cbc',parameter:'Demo observation',type:'text',value:'   '}],
  [{testId:'cbc',parameter:'Demo observation',type:'text',value:7}],
  [{testId:'cbc',parameter:'Demo observation',type:'text',value:'x'.repeat(201)}],
  [{testId:'cbc',parameter:'Demo observation',type:'text',value:'Demo finding',low:1}],
 ];
 for(const rows of invalid)expect((await submit(app,cookie,rows)).status).toBe(400);
 await store.add('orders','b',{id:'foreign',status:'Processing',tests:[{id:'cbc'}],history:[]});
 expect((await submit(app,cookie,results,'foreign')).status).toBe(404);
});

it('accepts qualitative values and optional units or limits, flagging only against supplied limits',async()=>{
 const {app,cookie}=await setup();
 const saved=await submit(app,cookie,[
  {testId:'cbc',parameter:'Both limits',type:'numeric',value:1,unit:'demo units',low:2,high:10},
  {testId:'cbc',parameter:'Lower only',type:'numeric',value:3,low:2,high:null},
  {testId:'cbc',parameter:'Upper only',type:'numeric',value:11,unit:'  ',high:10},
  {testId:'cbc',parameter:'No limits',type:'numeric',value:99,low:null,high:null},
  {testId:'cbc',parameter:'Observation',type:'text',value:'  Demo finding  ',unit:null},
 ]);
 expect(saved.status).toBe(200);
 const [both,lower,upper,none,text]=saved.body.results;
 expect(both).toMatchObject({type:'numeric',value:1,unit:'demo units',low:2,high:10,flag:'Low'});
 expect(lower).toMatchObject({value:3,unit:null,low:2,high:null,flag:'Within range'});
 expect(upper).toMatchObject({value:11,unit:null,low:null,high:10,flag:'High'});
 expect(none).toMatchObject({value:99,low:null,high:null,flag:null});
 expect(text).toEqual({testId:'cbc',parameter:'Observation',type:'text',value:'Demo finding',unit:null,low:null,high:null,flag:null});
});

it('returns reviewed results for correction with a mandatory reason and keeps an audit snapshot',async()=>{
 const {app,cookie}=await setup();
 expect((await sendBack(app,cookie,{reason:'Too early'})).status).toBe(409);
 await submit(app,cookie,results);
 expect((await request(app).post('/api/orders/order-1/return').send({reason:'No session'})).status).toBe(401);
 for(const body of [{},{reason:''},{reason:'   '},{reason:42},{reason:'x'.repeat(501)}])expect((await sendBack(app,cookie,body)).status).toBe(400);
 expect((await sendBack(app,cookie,{reason:'Wrong'},'missing')).status).toBe(404);

 const returned=await sendBack(app,cookie,{reason:'  Unit entered on the wrong parameter  '});
 expect(returned.status).toBe(200);
 expect(returned.body.status).toBe('Processing');
 expect(returned.body.lastReturn).toMatchObject({reason:'Unit entered on the wrong parameter',actor:'a@example.test'});
 const event=returned.body.history.at(-1);
 expect(event).toMatchObject({status:'Processing',action:'Returned for correction',reason:'Unit entered on the wrong parameter',actor:'a@example.test'});
 expect(event.results[0]).toMatchObject({parameter:'Demo measurement',value:12});
 expect(returned.body.results[0].value).toBe(12);

 expect((await verify(app,cookie)).status).toBe(409);
 expect((await sendBack(app,cookie,{reason:'Again'})).status).toBe(409);

 const resubmitted=await submit(app,cookie,[{...results[0],value:5}]);
 expect(resubmitted.status).toBe(200);expect(resubmitted.body.status).toBe('Review');expect(resubmitted.body.results[0].flag).toBe('Within range');
 const verified=await verify(app,cookie);
 expect(verified.status).toBe(200);
 expect(verified.body.history.map((h:any)=>h.status)).toEqual(['Review','Processing','Review','Verified']);
});

it('does not return results for an order in another organization',async()=>{
 const {app,cookie,store}=await setup();
 await store.add('orders','b',{id:'foreign',status:'Review',tests:[{id:'cbc'}],results,history:[]});
 expect((await sendBack(app,cookie,{reason:'Cross-tenant attempt'},'foreign')).status).toBe(404);
 expect((await store.list('orders','b'))[0].status).toBe('Review');
});

it('lets only one of a concurrent verify and return succeed',async()=>{
 const {app,cookie}=await setup();
 await submit(app,cookie,results);
 const responses=await Promise.all([verify(app,cookie),sendBack(app,cookie,{reason:'Concurrent correction'})]);
 expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
});

it('uses an atomic status check to prevent duplicate transitions',async()=>{
 const {app,cookie}=await setup('Ordered');
 const responses=await Promise.all([1,2].map(()=>request(app).patch('/api/orders/order-1').set('Cookie',cookie).send({status:'Collected'})));
 expect(responses.map(r=>r.status).sort()).toEqual([200,409]);
});
