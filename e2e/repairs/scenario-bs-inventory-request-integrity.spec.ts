import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';
test('Inventory requests are plant scoped and decisions do not issue stock',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never seed production inventory');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers=(plant:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plant});
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const suffix=randomUUID().slice(0,8),endpoint='/api/inventory/requests';
 try{
  const item=(plantId:string,key:string)=>db.inventoryItem.create({data:{name:'CI request '+key,itemCode:'CI-REQ-'+suffix+key,plantId,currentStock:10,unitCost:5,createdById:user,specification:'',imageUrls:'[]'}});
  const own=await item(a,'a'),foreign=await item(b,'b');
  const body={title:'CI material request',items:[{itemId:own.id,quantity:2,unitCost:999}]};
  expect((await request.post(endpoint,{headers:headers(a),data:{...body,items:[]}})).status()).toBe(400);
  expect((await request.post(endpoint,{headers:headers(a),data:{...body,items:[{itemId:own.id,quantity:-1}]}})).status()).toBe(400);
  expect((await request.post(endpoint,{headers:headers(a),data:{...body,items:[...body.items,{itemId:foreign.id,quantity:2}]}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers:headers(b),data:body})).status()).toBe(403);
  const made=await request.post(endpoint,{headers:headers(a),data:body});expect(made.status(),await made.text()).toBe(201);
  const created=(await made.json()).data,id=created.id,url=endpoint+'/'+id;
  expect(created.plantId).toBe(a);expect(created.items[0].unitCost).toBe(5);
  const other=await request.get(endpoint,{headers:headers(b)});expect(other.status()).toBe(200);expect((await other.json()).data.some((r:{id:string})=>r.id===id)).toBe(false);
  expect((await request.get(url,{headers:headers(b)})).status()).toBe(404);
  expect((await request.post(url+'/approve',{headers:headers(b),data:{}})).status()).toBe(404);
  expect((await request.put(url,{headers:headers(a),data:{status:'fulfilled'}})).status()).toBe(400);
  const decisions=await Promise.all([request.post(url+'/approve',{headers:headers(a),data:{}}),request.post(url+'/approve',{headers:headers(a),data:{}})]);
  expect(decisions.map(r=>r.status()).sort()).toEqual([200,409]);
  expect(await db.inventoryRequest.findUniqueOrThrow({where:{id}})).toMatchObject({status:'approved',plantId:a});
  expect((await db.inventoryItem.findUniqueOrThrow({where:{id:own.id}})).currentStock).toBe(10);
  expect((await request.put(url,{headers:headers(a),data:{title:'Changed'}})).status()).toBe(409);
 }finally{await db.$disconnect();}
});
