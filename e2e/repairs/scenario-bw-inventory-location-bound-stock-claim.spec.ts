import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';
import {inventoryAvailableClaim} from '../../src/lib/inventory-available-claim';

test('Stock claims reject obsolete storage snapshots and capture movement location',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never modify production inventory');
 const token=await getToken('inventory_manager'),plantId=await lookupPlantId(token,'PLANT-A'),user=await lookupUserByKey(token,'inventory_manager');
 const headers={Authorization:'Bearer '+token,'X-Plant-ID':plantId};
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const code='CI-CLAIM-'+randomUUID().slice(0,8);
 try{
  const loc=await db.inventoryLocation.create({data:{code:code+'A',name:'CI claim source',plantId,createdById:user}});
  const dest=await db.inventoryLocation.create({data:{code:code+'B',name:'CI claim target',plantId,createdById:user}});
  const item=await db.inventoryItem.create({data:{name:'CI claim item',itemCode:code,plantId,locationId:loc.id,currentStock:10,createdById:user,specification:'',imageUrls:'[]'}});
  await db.inventoryItem.update({where:{id:item.id},data:{locationId:dest.id}});
  expect(await db.inventoryItem.updateMany(inventoryAvailableClaim(item,8))).toEqual({count:0});
  const result=await request.post('/api/inventory/'+item.id+'/stock-movements',{headers,data:{type:'out',quantity:2,reason:'CI location-bound issue'}});
  expect(result.status(),await result.text()).toBe(201);
  expect((await result.json()).data).toMatchObject({previousStock:10,newStock:8,allocationPlantId:plantId,allocationLocationId:dest.id,allocationUnit:item.unitOfMeasure});
  expect(await db.inventoryStockAllocation.findMany({where:{itemId:item.id}})).toEqual([expect.objectContaining({locationId:dest.id,availableQty:8})]);
 }finally{await db.$disconnect();}
});
