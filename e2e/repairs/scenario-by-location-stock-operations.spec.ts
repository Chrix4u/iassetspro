import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';
test('Explicit location receipts, issues, counts and requisition custody conserve totals',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never seed production inventory');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers={Authorization:'Bearer '+token,'X-Plant-ID':a};const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const code='CI-LOCOPS-'+randomUUID().slice(0,8);
 try{
  const loc=(suffix:string,plantId:string)=>db.inventoryLocation.create({data:{code:code+suffix,name:code+suffix,plantId,createdById:user}});
  const primary=await loc('A',a),secondary=await loc('B',a),foreign=await loc('C',b);
  const item=await db.inventoryItem.create({data:{name:code,itemCode:code,plantId:a,locationId:primary.id,currentStock:10,createdById:user,specification:'',imageUrls:'[]'}});
  const movement='/api/inventory/'+item.id+'/stock-movements';
  const move=(type:string,quantity:number,locationId:string)=>request.post(movement,{headers,data:{type,quantity,locationId,reason:'CI verified movement'}});
  const check=async(p:number,s:number,total:number)=>{expect(Object.fromEntries((await db.inventoryStockAllocation.findMany({where:{itemId:item.id}})).map(r=>[r.locationId,r.availableQty]))).toEqual({[primary.id]:p,[secondary.id]:s});expect((await db.inventoryItem.findUniqueOrThrow({where:{id:item.id}})).currentStock).toBe(total);};
  expect((await move('in',1,foreign.id)).status()).toBe(409);
  const incoming=await move('in',6,secondary.id);expect(incoming.status(),await incoming.text()).toBe(201);expect((await incoming.json()).data).toMatchObject({previousStock:10,newStock:16,allocationBefore:0,allocationAfter:6});await check(10,6,16);
  expect((await move('out',7,secondary.id)).status()).toBe(400);
  expect((await move('out',2,secondary.id)).status()).toBe(201);await check(10,4,14);
  const count=await request.post('/api/inventory/adjustments',{headers,data:{itemId:item.id,locationId:secondary.id,type:'loss',expectedStock:4,countedStock:3,reason:'CI physical count'}});expect(count.status(),await count.text()).toBe(201);
  const countId=(await count.json()).data.id;
  const reviewed=await request.put('/api/inventory/adjustments/'+countId,{headers,data:{action:'approve'}});expect(reviewed.status(),await reviewed.text()).toBe(200);await check(10,3,13);
  const made=await request.post('/api/inventory/requests',{headers,data:{title:'CI secondary request',items:[{itemId:item.id,quantity:2}]}});expect(made.status(),await made.text()).toBe(201);
  const rec=(await made.json()).data,url='/api/inventory/requests/'+rec.id,lineId=rec.items[0].id;
  expect((await request.post(url+'/approve',{headers,data:{}})).status()).toBe(200);
  const action=(data:object)=>request.post(url+'/custody',{headers,data:{confirmed:true,...data}});
  expect((await action({action:'reserve',expectedVersion:0,locations:{[lineId]:secondary.id}})).status()).toBe(200);await check(10,1,11);
  const ledger=await request.get('/api/inventory/locations/'+secondary.id+'/ledger',{headers});expect(ledger.status()).toBe(200);expect((await ledger.json()).data.items[0]).toMatchObject({currentStock:1,reservedQuantity:2});
  expect((await action({action:'issue',expectedVersion:1,lineId,quantity:1})).status()).toBe(200);await check(10,1,11);
  expect((await action({action:'release',expectedVersion:2,notes:'Unused returned to same location'})).status()).toBe(200);await check(10,2,12);
 }finally{await db.$disconnect();}
});

test('Retire only zero secondary allocations; preserve stock and history',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never seed production inventory');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers={Authorization:'Bearer '+token,'X-Plant-ID':a};
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const code='CI-RETIRE-'+randomUUID().slice(0,8);
 try{
  const primary=await db.inventoryLocation.create({data:{code:code+'A',name:code+'A',plantId:a,createdById:user}});
  const secondary=await db.inventoryLocation.create({data:{code:code+'B',name:code+'B',plantId:a,createdById:user}});
  const item=await db.inventoryItem.create({data:{name:code,itemCode:code,plantId:a,locationId:primary.id,currentStock:10,createdById:user,specification:'',imageUrls:'[]'}});
  const movement='/api/inventory/'+item.id+'/stock-movements';
  const move=(type:string,quantity:number)=>request.post(movement,{headers,data:{type,quantity,locationId:secondary.id,reason:'CI retirement fixture'}});
  const retire=(locationId:string,extra:object={},h:Record<string,string>=headers)=>request.post('/api/inventory/locations/'+locationId+'/retire-allocation',{headers:h,data:{itemId:item.id,confirmEmpty:true,reason:'CI physical empty confirmation',...extra}});
  expect((await move('in',2)).status()).toBe(201);
  expect((await retire(secondary.id)).status()).toBe(409);
  expect((await move('out',2)).status()).toBe(201);
  expect((await retire(primary.id)).status()).toBe(409);
  expect((await retire(secondary.id,{confirmEmpty:false})).status()).toBe(400);
  expect((await retire(secondary.id,{}, {...headers,'X-Plant-ID':b})).status()).toBe(404);
  const response=await retire(secondary.id);expect(response.status(),await response.text()).toBe(201);
  expect(await db.inventoryStockAllocation.findMany({where:{itemId:item.id}})).toEqual([expect.objectContaining({locationId:primary.id,availableQty:10})]);
  expect((await db.inventoryItem.findUniqueOrThrow({where:{id:item.id}})).currentStock).toBe(10);
  expect(await db.inventoryBalanceEvent.count({where:{itemId:item.id,eventType:'empty_allocation_retired'}})).toBe(1);
  expect((await retire(secondary.id)).status()).toBe(409);
 }finally{await db.$disconnect();}
});
