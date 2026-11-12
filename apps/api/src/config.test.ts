import request from 'supertest';
import {expect,it} from 'vitest';
import {createApp} from './app.js';
import {MemoryStore} from './store.js';

it('exposes only public branding and demo mode in configuration',async()=>{
 const app=createApp(new MemoryStore(),{email:'admin@example.test',password:'test-secret',tenant:'private-tenant',organizationName:'  Example Laboratory  '});
 const response=await request(app).get('/api/config');
 expect(response.status).toBe(200);
 expect(response.body).toEqual({demo:false,organizationName:'Example Laboratory'});
});
it('uses default branding for blank configuration and rejects excessive names',async()=>{
 const config={email:'admin@example.test',password:'test-secret',tenant:'test',organizationName:'  '};
 expect((await request(createApp(new MemoryStore(),config)).get('/api/config')).body.organizationName).toBe('CareAxis Laboratory');
 expect(()=>createApp(new MemoryStore(),{...config,organizationName:'x'.repeat(101)})).toThrow('Organization name');
});
