import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';

test('Location journal observes transactional balance and bucket changes without changing stock',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never seed production inventory');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers=(plant:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plant});
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const suffix=randomUUID().slice(0,8);
 try{
  const makeLocation=(code:string)=>db.inventoryLocation.create({data:{code:'CI-LEDGER-'+suffix+code,name:'CI Ledger '+code,plantId:a,createdById:user}});
  const source=await makeLocation('a'),target=await makeLocation('b');
  const item=await db.inventoryItem.create({data:{name:'CI ledger item',itemCode:'CI-LEDGER-'+suffix,plantId:a,locationId:source.id,currentStock:10,createdById:user,specification:'',imageUrls:'[]'}});
  await db.inventoryItem.update({where:{id:item.id},data:{currentStock:7}});
  await db.inventoryItem.update({where:{id:item.id},data:{description:'No balance change'}});
  await expect(db.$transaction(async tx=>{await tx.inventoryItem.update({where:{id:item.id},data:{currentStock:99}});throw Error('rollback journal');})).rejects.toThrow('rollback journal');
  let events=await db.inventoryBalanceEvent.findMany({where:{itemId:item.id},orderBy:{id:'asc'}});
  expect(events.map(e=>[e.eventType,e.quantityBefore,e.quantityAfter])).toEqual([['created',null,10],['updated',10,7]]);
  await db.inventoryItem.update({where:{id:item.id},data:{locationId:target.id}});
  events=await db.inventoryBalanceEvent.findMany({where:{itemId:item.id},orderBy:{id:'asc'}});
  expect(events.slice(2).map(e=>[e.locationId,e.eventType,e.quantityBefore,e.quantityAfter])).toEqual([[source.id,'left_bucket',7,null],[target.id,'entered_bucket',null,7]]);
  const url=(id:string)=>'/api/inventory/locations/'+id+'/ledger';
  const result=await request.get(url(target.id),{headers:headers(a)});expect(result.status(),await result.text()).toBe(200);
  const data=(await result.json()).data;
  expect(data.items).toEqual([expect.objectContaining({id:item.id,currentStock:7,quantityValid:true})]);
  expect(data.events).toEqual([expect.objectContaining({itemId:item.id,eventType:'entered_bucket',quantityAfter:7})]);
  expect(data.physicalCountVerified).toBe(false);
  const old=await request.get(url(source.id),{headers:headers(a)});expect(old.status()).toBe(200);expect((await old.json()).data.items).toEqual([]);
  expect((await request.get(url(target.id),{headers:headers(b)})).status()).toBe(404);
  expect((await request.get(url(target.id))).status()).toBe(401);
  expect((await request.get(url(target.id)+'?itemPage=0',{headers:headers(a)})).status()).toBe(400);
  expect((await db.inventoryItem.findUniqueOrThrow({where:{id:item.id}})).currentStock).toBe(7);
 }finally{await db.$disconnect();}
});
