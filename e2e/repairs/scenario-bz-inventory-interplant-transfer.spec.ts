import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId,lookupUserByKey} from './helpers/api';

test('Inter-plant transfer: dual scope, conserved value, approved hold and atomic receipt',async({request})=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Never seed production inventory');
 const token=await getToken('inventory_manager'),a=await lookupPlantId(token,'PLANT-A'),b=await lookupPlantId(token,'PLANT-B'),user=await lookupUserByKey(token,'inventory_manager');
 const headers={Authorization:'Bearer '+token};
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const code='CI-IPT-'+randomUUID().slice(0,8);
 try{
  const from=await db.inventoryLocation.create({data:{code:code+'A',name:code+'A',plantId:a,createdById:user}});
  const to=await db.inventoryLocation.create({data:{code:code+'B',name:code+'B',plantId:b,createdById:user}});
  const createItem=(suffix:string,plantId:string,locationId:string,currentStock:number,unitCost:number)=>db.inventoryItem.create({data:{itemCode:code+suffix,name:'Equivalent CI bearing',plantId,locationId,currentStock,unitCost,category:'spare_part',supplierPartNumber:'CI-OEM-1',unitOfMeasure:'each',specification:'',imageUrls:'[]',createdById:user}});
  const source=await createItem('S',a,from.id,10,25),dest=await createItem('D',b,to.id,2,25),wrong=await createItem('W',b,to.id,1,30);
  const endpoint='/api/inventory/interplant-transfers';
  const data={sourceItemId:source.id,destinationItemId:dest.id,sourceLocationId:from.id,destinationLocationId:to.id,quantity:4,confirmEquivalent:true,equivalenceReason:'CI fixture matching manufacturer identity'};
  const post=(d:object=data,h:Record<string,string>=headers)=>request.post(endpoint,{headers:h,data:d});
  const check=async(s:number,d:number)=>{
   const stocks=await db.inventoryItem.findMany({where:{id:{in:[source.id,dest.id]}}});
   expect(stocks.find(i=>i.id===source.id)?.currentStock).toBe(s);
   expect(stocks.find(i=>i.id===dest.id)?.currentStock).toBe(d);
   expect(stocks.reduce((sum,i)=>sum+i.currentStock*(i.unitCost??0),0)).toBe(300);
   expect(await db.inventoryStockAllocation.findFirst({where:{itemId:source.id,locationId:from.id}})).toMatchObject({availableQty:s});
   expect(await db.inventoryStockAllocation.findFirst({where:{itemId:dest.id,locationId:to.id}})).toMatchObject({availableQty:d});
  };
  expect((await post(data,{...headers,'X-Plant-ID':a})).status()).toBe(403);
  expect((await post({...data,destinationItemId:wrong.id})).status()).toBe(409);
  expect((await post({...data,quantity:11})).status()).toBe(409);
  expect((await post({...data,confirmEquivalent:false})).status()).toBe(400);
  const made=await post();expect(made.status(),await made.text()).toBe(201);const record=(await made.json()).data;
  expect(record).toMatchObject({status:'pending',unitCost:25,transferValue:100});
  const act=(action:string,extra:object={})=>request.put(endpoint+'/'+record.id,{headers,data:{action,...extra}});
  expect((await act('receive',{confirmReceived:true})).status()).toBe(409);
  expect((await act('approve',{confirmEquivalent:true})).status()).toBe(200);await check(10,2);
  const held=await request.post('/api/inventory/'+source.id+'/stock-movements',{headers:{...headers,'X-Plant-ID':a},data:{type:'out',quantity:1,locationId:from.id,reason:'CI hold rejection'}});
  expect(held.status(),await held.text()).toBe(409);await check(10,2);
  expect((await act('receive')).status()).toBe(400);
  const receipt=await act('receive',{confirmReceived:true});expect(receipt.status(),await receipt.text()).toBe(200);await check(6,6);
  const final=(await receipt.json()).data;expect(final.status).toBe('completed');expect(final.sourceMovementId).toBeTruthy();expect(final.destinationMovementId).toBeTruthy();
  const movements=await db.stockMovement.findMany({where:{referenceType:'interplant_transfer',referenceId:record.id}});
  expect(movements).toHaveLength(2);expect(movements).toEqual(expect.arrayContaining([expect.objectContaining({id:final.sourceMovementId,itemId:source.id,type:'out',quantity:4,allocationBefore:10,allocationAfter:6}),expect.objectContaining({id:final.destinationMovementId,itemId:dest.id,type:'in',quantity:4,allocationBefore:2,allocationAfter:6})]));
  expect(await db.auditLog.count({where:{entityType:'inventory_interplant_transfer',entityId:record.id,action:'receive'}})).toBe(2);
  expect((await act('receive',{confirmReceived:true})).status()).toBe(409);await check(6,6);
  const next=await post({...data,quantity:1});expect(next.status()).toBe(201);const nextId=(await next.json()).data.id;
  const update=(action:string,extra:object={})=>request.put(endpoint+'/'+nextId,{headers,data:{action,...extra}});
  expect((await update('approve',{confirmEquivalent:true})).status()).toBe(200);
  expect((await update('cancel',{reason:'CI physical stock remains at source'})).status()).toBe(400);
  expect((await update('cancel',{reason:'CI physical stock remains at source',confirmReturned:true})).status()).toBe(200);await check(6,6);
 }finally{await db.$disconnect();}
});
