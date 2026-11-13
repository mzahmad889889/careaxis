import request from 'supertest';
import {describe,expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

// Fictional credentials and documentation-range addresses (RFC 5737) used only for tests.
const base={email:'admin@example.test',password:'Testing-password-123',tenant:'t'};
const wrong={email:'admin@example.test',password:'wrong-password'};
const failTenTimes=async(app:any,forwardedFor:string)=>{for(let i=0;i<10;i++)expect((await request(app).post('/api/login').set('X-Forwarded-For',forwardedFor).send(wrong)).status).toBe(401);};
const loginStatus=async(app:any,forwardedFor:string,body:object=wrong)=>(await request(app).post('/api/login').set('X-Forwarded-For',forwardedFor).send(body)).status;

// Each failed login runs the password hash (timing protection), so these many-login tests get more time.
describe('login throttling behind a reverse proxy',{timeout:30_000},()=>{
 it('throttles each visitor separately when one proxy hop is trusted',async()=>{
  const app=createApp(new MemoryStore(),{...base,trustProxy:1});
  await failTenTimes(app,'198.51.100.7');
  expect(await loginStatus(app,'198.51.100.7')).toBe(429);
  // Another visitor behind the same proxy is not locked out.
  expect(await loginStatus(app,'203.0.113.9')).toBe(401);
  expect(await loginStatus(app,'203.0.113.9',{email:base.email,password:base.password})).toBe(200);
 });

 it('cannot be bypassed by adding fake addresses in front of the proxy-added one',async()=>{
  const app=createApp(new MemoryStore(),{...base,trustProxy:1});
  // Only the address appended by the trusted proxy (the last entry) identifies the visitor.
  for(let i=0;i<10;i++)expect(await loginStatus(app,`192.0.2.${i}, 198.51.100.7`)).toBe(401);
  expect(await loginStatus(app,'192.0.2.200, 198.51.100.7')).toBe(429);
 });

 it('ignores forwarding headers by default, so they cannot be used to dodge the limit',async()=>{
  const app=createApp(new MemoryStore(),base);
  await failTenTimes(app,'198.51.100.7');
  expect(await loginStatus(app,'203.0.113.9')).toBe(429);
 });

 it('accepts only a small whole number of proxy hops',()=>{
  for(const trustProxy of [-1,1.5,6,Number.NaN])expect(()=>createApp(new MemoryStore(),{...base,trustProxy})).toThrow('TRUST_PROXY');
  expect(()=>createApp(new MemoryStore(),{...base,trustProxy:0})).not.toThrow();
 });
});
