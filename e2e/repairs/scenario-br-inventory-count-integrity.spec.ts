import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';
test('Physical inventory count approvals are scoped, immutable and atomic',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never seed production inventory');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers=(plant:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plant});
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const suffix=randomUUID().slice(0,8),endpoint='/api/inventory/adjustments';
 try{
  const make=(plantId:string,key:string)=>db.inventoryItem.create({data:{name:'CI count '+key,itemCode:'CI-COUNT-'+suffix+key,plantId,currentStock:10,createdById:user,specification:'',imageUrls:'[]'}});
  const item=await make(a,'a'),foreign=await make(b,'b');
  const data={itemId:item.id,type:'loss',expectedStock:10,countedStock:7,reason:'CI physical count'};
  expect((await request.post(endpoint,{headers:headers(a),data:{...data,countedStock:11}})).status()).toBe(400);
  expect((await request.post(endpoint,{headers:headers(a),data:{...data,expectedStock:9}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers:headers(a),data:{...data,itemId:foreign.id}})).status()).toBe(403);
  const created=await request.post(endpoint,{headers:headers(a),data});expect(created.status(),await created.text()).toBe(201);
  const id=(await created.json()).data.id,url=endpoint+'/'+id;
  const foreignList=await request.get(endpoint,{headers:headers(b)});expect(foreignList.status()).toBe(200);expect((await foreignList.json()).data.some((r:{id:string})=>r.id===id)).toBe(false);
  expect((await request.put(url,{headers:headers(b),data:{action:'approve'}})).status()).toBe(403);
  const results=await Promise.all([request.put(url,{headers:headers(a),data:{action:'approve',type:'gain'}}),request.put(url,{headers:headers(a),data:{action:'approve',type:'gain'}})]);
  expect(results.map(r=>r.status()).sort()).toEqual([200,409]);
  expect((await db.inventoryItem.findUniqueOrThrow({where:{id:item.id}})).currentStock).toBe(7);
  const movement=await db.stockMovement.findMany({where:{referenceType:'adjustment',referenceId:id}});expect(movement).toHaveLength(1);expect(movement[0]).toMatchObject({previousStock:10,newStock:7,quantity:3});
  const second=await request.post(endpoint,{headers:headers(a),data:{...data,type:'correction',expectedStock:7,countedStock:9}});expect(second.status(),await second.text()).toBe(201);
  const secondId=(await second.json()).data.id;await db.inventoryItem.update({where:{id:item.id},data:{currentStock:8}});
  expect((await request.put(endpoint+'/'+secondId,{headers:headers(a),data:{action:'approve'}})).status()).toBe(409);
  expect((await db.inventoryItem.findUniqueOrThrow({where:{id:item.id}})).currentStock).toBe(8);
  expect((await request.put(endpoint+'/'+secondId,{headers:headers(a),data:{action:'reject'}})).status()).toBe(200);
 }finally{await db.$disconnect();}
});
