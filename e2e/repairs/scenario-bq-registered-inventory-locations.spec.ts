import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';

test('Registered storage locations require reviewed ownership and preserve inventory balances',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never seed production storage');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers=(plant:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plant});
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const suffix=randomUUID().slice(0,8),endpoint='/api/inventory/locations';
 try{
  const payload={code:'CI-OWN-'+suffix,name:'CI confirmed empty storage',type:'warehouse',plantId:a};
  expect((await request.post(endpoint,{headers:headers(a),data:{...payload,plantId:null}})).status()).toBe(400);
  expect((await request.post(endpoint,{headers:headers(b),data:payload})).status()).toBe(403);
  const made=await request.post(endpoint,{headers:headers(a),data:payload});expect(made.status(),await made.text()).toBe(201);
  const dest=(await made.json()).data,foreign=await db.inventoryLocation.create({data:{code:'CI-FOREIGN-'+suffix,name:'CI foreign',plantId:b,createdById:user}});
  const legacy=await db.inventoryLocation.create({data:{code:'CI-LEGACY-'+suffix,name:'CI legacy',createdById:user}});
  const attached=await db.inventoryItem.create({data:{name:'CI legacy item',itemCode:'CI-LEGACY-ITEM-'+suffix,plantId:a,locationId:legacy.id,currentStock:4,createdById:user,specification:'',imageUrls:'[]'}});
  const ownList=await request.get(endpoint,{headers:headers(a)});expect(ownList.status()).toBe(200);
  const own=(await ownList.json()).data;expect(own.some((l:{id:string})=>l.id===legacy.id)).toBe(true);expect(own.some((l:{id:string})=>l.id===foreign.id)).toBe(false);
  expect((await request.get(endpoint+'/'+foreign.id,{headers:headers(a)})).status()).toBe(404);
  expect((await request.put(endpoint+'/'+legacy.id,{headers:headers(a),data:{plantId:a}})).status()).toBe(400);
  const claim=await request.put(endpoint+'/'+legacy.id,{headers:headers(a),data:{plantId:a,confirmOwnership:true}});expect(claim.status(),await claim.text()).toBe(200);
  expect((await db.inventoryLocation.findUniqueOrThrow({where:{id:legacy.id}})).plantId).toBe(a);
  expect((await request.put(endpoint+'/'+legacy.id,{headers:headers(a),data:{plantId:b,confirmOwnership:true}})).status()).toBe(409);
  expect((await request.delete(endpoint+'/'+legacy.id,{headers:headers(a)})).status()).toBe(409);
  expect(await db.inventoryItem.findUniqueOrThrow({where:{id:attached.id}})).toMatchObject({locationId:legacy.id,currentStock:4,plantId:a});
  const itemData={itemCode:'CI-REGISTERED-'+suffix,name:'CI initially bound item',plantId:a,currentStock:3};
  expect((await request.post('/api/inventory',{headers:headers(a),data:{...itemData,locationId:foreign.id}})).status()).toBe(409);
  const item=await request.post('/api/inventory',{headers:headers(a),data:itemData});expect(item.status(),await item.text()).toBe(201);
  const id=(await item.json()).data.id,url='/api/inventory/'+id;
  expect((await request.put(url,{headers:headers(a),data:{locationId:legacy.id}})).status()).toBe(409);
  const binding=await request.put(url,{headers:headers(a),data:{locationId:legacy.id,confirmLocation:true}});expect(binding.status(),await binding.text()).toBe(200);
  expect((await request.put(url,{headers:headers(a),data:{locationId:dest.id,confirmLocation:true}})).status()).toBe(409);
  const move=await request.post('/api/inventory/transfers',{headers:headers(a),data:{itemId:id,fromLocationId:legacy.id,toLocationId:dest.id,quantity:3}});expect(move.status(),await move.text()).toBe(201);
  const transferUrl='/api/inventory/transfers/'+(await move.json()).data.id;
  expect((await request.put(transferUrl,{headers:headers(a),data:{action:'approve'}})).status()).toBe(200);
  expect((await request.put(transferUrl,{headers:headers(a),data:{action:'complete',confirmReceived:true}})).status()).toBe(200);
  expect(await db.inventoryItem.findUniqueOrThrow({where:{id}})).toMatchObject({locationId:dest.id,currentStock:3,plantId:a});
 }finally{await db.$disconnect();}
});
