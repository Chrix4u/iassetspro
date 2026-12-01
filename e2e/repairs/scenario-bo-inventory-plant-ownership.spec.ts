import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { getToken, lookupPlantId } from './helpers/api';

test('Inventory master records preserve plant ownership and enforce selected plant scope', async ({request}) => {
  const isolated=process.env.CI==='true' && process.env.DATABASE_URL?.includes('/repairs_uat?schema=public') && process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
  if(process.env.CI==='true' && !isolated) throw Error('Requires isolated Repairs UAT database');
  test.skip(!isolated, 'Inventory fixtures never enter production');
  const token=await getToken('inventory_manager');
  const a=await lookupPlantId(token,'PLANT-A'), b=await lookupPlantId(token,'PLANT-B');
  const headers=(plantId:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plantId});
  const itemCode='CI-PLANT-'+randomUUID().slice(0,10);
  const payload={itemCode,name:'CI plant-owned item',plantId:a,currentStock:3,category:'spare_part'};
  expect((await request.post('/api/inventory',{headers:headers(b),data:payload})).status()).toBe(403);
  const made=await request.post('/api/inventory',{headers:headers(a),data:payload});
  expect(made.status(),await made.text()).toBe(201);
  const id=(await made.json()).data.id, url='/api/inventory/'+id;
  expect((await request.get(url,{headers:headers(b)})).status()).toBe(403);
  expect((await request.put(url,{headers:headers(b),data:{name:'Wrong scope'}})).status()).toBe(403);
  expect((await request.delete(url,{headers:headers(b)})).status()).toBe(403);
  expect((await request.put(url,{headers:headers(a),data:{plantId:b}})).status()).toBe(400);
  const edit=await request.put(url,{headers:headers(a),data:{plantId:a,name:'CI permitted metadata edit'}});
  expect(edit.status(),await edit.text()).toBe(200);
  const after=await request.get(url,{headers:headers(a)});
  expect(after.status()).toBe(200);
  expect((await after.json()).data).toMatchObject({id,plantId:a,isActive:true,currentStock:3,name:'CI permitted metadata edit'});
  expect((await request.post(url+'/stock-movements',{headers:headers(b),data:{type:'out',quantity:1}})).status()).toBe(403);
});
