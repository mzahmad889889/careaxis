import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from './app.js';
import { MemoryStore } from './store.js';

it('protects patient records, rejects duplicates and prevents invalid sample transitions', async () => {
  const app = createApp(new MemoryStore(), {email:'admin@example.test', password:'Testing-password-123', tenant:'lab-a'});
  expect((await request(app).get('/api/patients')).status).toBe(401);
  const login = await request(app).post('/api/login').send({email:'admin@example.test',password:'Testing-password-123'});
  const cookie = login.headers['set-cookie'];
  expect(login.status).toBe(200);
  // The catalog starts empty; add a fictional test before ordering it.
  expect((await request(app).post('/api/catalog').set('Cookie',cookie).send({code:'cbc',name:'Demo Count',department:'Demo',sample:'Demo sample',price:800,tat:'6 hours'})).status).toBe(201);
  const patient = await request(app).post('/api/patients').set('Cookie',cookie).send({name:'Example Patient',phone:'03001234567',age:32,sex:'Female'});
  expect(patient.status).toBe(201);
  expect((await request(app).post('/api/patients').set('Cookie',cookie).send({name:'Example Patient',phone:'03001234567',age:32,sex:'Female'})).status).toBe(409);
  const order = await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:patient.body.id, testIds:['cbc']});
  expect(order.status).toBe(201);
  expect(order.body.total).toBe(800);
  expect((await request(app).patch('/api/orders/'+order.body.id).set('Cookie',cookie).send({status:'Completed'})).status).toBe(400);
  // New orders reach Collected through sample collection, not the generic status endpoint.
  expect((await request(app).patch('/api/orders/'+order.body.id).set('Cookie',cookie).send({status:'Collected'})).status).toBe(409);
  const collected = await request(app).post('/api/samples/'+order.body.sampleIds[0]+'/collect').set('Cookie',cookie).send({});
  expect(collected.status).toBe(200);
  expect(collected.body.order.status).toBe('Collected');
  expect((await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:patient.body.id,testIds:['invalid']})).status).toBe(400);
  expect((await request(app).post('/api/patients').set('Cookie',cookie).send({name:'A',phone:'bad',age:-2,sex:'Female'})).status).toBe(400);
  expect((await request(app).post('/api/orders').set('Cookie',cookie).send({patientId:'other-tenant-patient',testIds:['cbc']})).status).toBe(400);
  await request(app).post('/api/logout').set('Cookie',cookie).send({});
  expect((await request(app).get('/api/patients').set('Cookie',cookie)).status).toBe(401);
});

it('scopes storage records to their organization', async () => {
  const store = new MemoryStore();
  await store.add('patients','lab-a',{id:'p1',name:'Private'});
  expect(await store.list('patients','lab-b')).toEqual([]);
  expect(await store.update('patients','lab-b','p1',{name:'Changed'})).toBeNull();
});
