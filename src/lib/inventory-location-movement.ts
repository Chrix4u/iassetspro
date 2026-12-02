import type { Prisma } from '@prisma/client';
import { registeredInventoryLocation } from '@/lib/inventory-location-ownership';
import { reject } from '@/lib/inventory-relocation';
import type { InventoryAvailableSnapshot } from '@/lib/inventory-available-claim';

export async function locationAvailable(tx:Prisma.TransactionClient,item:InventoryAvailableSnapshot,locationId:string,allowNew=false,ignoreInterplantId?:string){
  if(!item.isActive||!item.locationId)return reject(409,'An active item with a registered primary location is required');
  await registeredInventoryLocation(tx,locationId,item.plantId);
  const buckets=await tx.inventoryStockAllocation.findMany({where:{itemId:item.id}});
  if(!buckets.length||buckets.filter(a=>a.locationId===item.locationId).length!==1||buckets.some(a=>!a.locationId||a.plantId!==item.plantId||a.unitOfMeasure!==item.unitOfMeasure||!a.isActive||!Number.isFinite(a.availableQty)||a.availableQty<0)||!Number.isFinite(item.currentStock)||Math.abs(buckets.reduce((sum,a)=>sum+a.availableQty,0)-item.currentStock)>1e-9)return reject(409,'Allocation balances require reconciliation');
  const registered=await tx.inventoryLocation.count({where:{id:{in:[...new Set(buckets.map(a=>a.locationId!))]},plantId:item.plantId,isActive:true}});
  if(registered!==new Set(buckets.map(a=>a.locationId)).size)return reject(409,'An allocated location requires reconciliation');
  const bucket=buckets.find(a=>a.locationId===locationId);
  if(!bucket&&!allowNew)return reject(409,'No allocation exists at this location');
  if(await tx.inventoryTransfer.findFirst({where:{itemId:item.id,status:'in_transit',allocationMode:'allocated'},select:{id:true}}))return reject(409,'Complete or cancel the approved transfer first');
  if(await tx.inventoryInterplantTransfer.findFirst({where:{status:{in:['approved','in_transit']},...(ignoreInterplantId?{id:{not:ignoreInterplantId}}:{}),OR:[{sourceItemId:item.id},{destinationItemId:item.id}]},select:{id:true}}))return reject(409,'Complete or cancel the approved inter-plant transfer first');
  return bucket?.availableQty??0;
}
export async function recordLocationMovement(tx:Prisma.TransactionClient,item:InventoryAvailableSnapshot,input:{locationId:string;before:number;after:number;type:'in'|'out'|'adjustment';actorId:string;reason:string|null;referenceType:string|null;referenceId:string|null;notes:string|null;allowNew?:boolean;ignoreInterplantId?:string}){
  const observed=await locationAvailable(tx,item,input.locationId,input.allowNew,input.ignoreInterplantId);
  const delta=input.after-input.before,next=item.currentStock+delta;
  if(observed!==input.before)return reject(409,'Location balance changed; refresh before continuing');
  if(!Number.isFinite(delta)||!Number.isFinite(next)||!Number.isFinite(input.after)||input.after<0||next<0||delta===0||next===item.currentStock||Math.abs((next-item.currentStock)-delta)>1e-9)return reject(409,'Insufficient location stock or unsupported quantity precision');
  // AFTER INSERT applies the exact bucket change and item total in this transaction.
  // The database trigger rechecks the locked item and every relevant invariant.
  return tx.stockMovement.create({data:{itemId:item.id,type:input.type,quantity:Math.abs(delta),previousStock:item.currentStock,newStock:next,allocationPlantId:item.plantId,allocationLocationId:input.locationId,allocationUnit:item.unitOfMeasure,allocationBefore:input.before,allocationAfter:input.after,performedById:input.actorId,reason:input.reason,referenceType:input.referenceType,referenceId:input.referenceId,notes:input.notes},include:{performedBy:{select:{id:true,fullName:true,username:true}}}});
}
