import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';
test('Allocation projection follows stock writes and exposes scoped readiness',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never modify production inventory');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers=(plant:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plant});
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const suffix=randomUUID().slice(0,8),code='CI-ALLOC-'+suffix;
 try{
  const location=await db.inventoryLocation.create({data:{code,name:'CI allocation location',plantId:a,createdById:user}});
  const item=await db.inventoryItem.create({data:{name:'CI allocation',itemCode:code,plantId:a,currentStock:9,createdById:user,specification:'',imageUrls:'[]'}});
  const allocation=async()=>db.inventoryStockAllocation.findMany({where:{itemId:item.id}});
  expect(await allocation()).toEqual([expect.objectContaining({plantId:a,locationId:null,availableQty:9})]);
  const endpoint='/api/inventory/locations/allocation-readiness?search='+code;
  const missing=await request.get(endpoint,{headers:headers(a)});expect(missing.status(),await missing.text()).toBe(200);
  expect((await missing.json()).data).toMatchObject({needsReview:1,ready:0,items:[expect.objectContaining({id:item.id,status:'missing_location'})],physicalCountVerified:false,splitTransfersEnabled:false});
  const foreign=await request.get(endpoint,{headers:headers(b)});expect(foreign.status()).toBe(200);expect((await foreign.json()).data.items).toEqual([]);
  const row=(await allocation())[0];
  await expect(db.inventoryStockAllocation.update({where:{id:row.id},data:{availableQty:99}})).rejects.toThrow();
  expect((await allocation())[0].availableQty).toBe(9);
  await db.inventoryItem.update({where:{id:item.id},data:{locationId:location.id,currentStock:7}});
  expect(await allocation()).toEqual([expect.objectContaining({locationId:location.id,availableQty:7})]);
  await expect(db.$transaction(async tx=>{await tx.inventoryItem.update({where:{id:item.id},data:{currentStock:3}});throw Error('rollback allocation');})).rejects.toThrow('rollback allocation');
  expect((await allocation())[0].availableQty).toBe(7);
  const ready=await request.get(endpoint+'&status=all',{headers:headers(a)});expect(ready.status()).toBe(200);
  expect((await ready.json()).data).toMatchObject({ready:1,needsReview:0,items:[expect.objectContaining({status:'book_ready',allocationCount:1,availableQty:7})]});
  const ledger=await request.get('/api/inventory/locations/'+location.id+'/ledger',{headers:headers(a)});expect(ledger.status()).toBe(200);
  expect((await ledger.json()).data.items).toEqual([expect.objectContaining({id:item.id,allocationValid:true,currentStock:7})]);
  await db.inventoryItem.delete({where:{id:item.id}});
  expect(await allocation()).toEqual([]);
 }finally{await db.$disconnect();}
});
