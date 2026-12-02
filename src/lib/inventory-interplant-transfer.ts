import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import type { SessionData } from '@/lib/auth';
import type { PlantScopeResult } from '@/lib/plant-scope';
import { canAccessPlantStrict } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { assertNoOpenReservations } from '@/lib/inventory-reservation-guards';
import { locationAvailable,recordLocationMovement } from '@/lib/inventory-location-movement';
import { reject } from '@/lib/inventory-relocation';

export function parseInterplantRequest(body:unknown){
  if(!body||typeof body!=='object')return reject(400,'Transfer details required');
  const b=body as Record<string,unknown>;
  const required=(key:string)=>{const v=b[key];if(typeof v!=='string'||!v.trim()||v.length>200)return reject(400,'Choose valid source and destination identities');return v.trim();};
  const sourceItemId=required('sourceItemId'),destinationItemId=required('destinationItemId'),sourceLocationId=required('sourceLocationId'),destinationLocationId=required('destinationLocationId');
  if(sourceItemId===destinationItemId||sourceLocationId===destinationLocationId)return reject(400,'Choose two separate plant-owned inventory records and locations');
  if(typeof b.quantity!=='number'||!Number.isFinite(b.quantity)||b.quantity<=0)return reject(400,'Enter a positive finite quantity');
  if(b.confirmEquivalent!==true||typeof b.equivalenceReason!=='string'||b.equivalenceReason.trim().length<10||b.equivalenceReason.length>2000)return reject(400,'Confirm the two inventory records represent the same physical part and document the evidence');
  return {sourceItemId,destinationItemId,sourceLocationId,destinationLocationId,quantity:b.quantity,equivalenceReason:b.equivalenceReason.trim()};
}
type Input=ReturnType<typeof parseInterplantRequest>;
type ValuationItem={plantId:string;unitOfMeasure:string;unitCost:number|null;category:string;supplierPartNumber:string|null;isActive:boolean};
export function validateInterplantValuation(source:ValuationItem,dest:ValuationItem,qty:number){
  if(source.plantId===dest.plantId||!source.isActive||!dest.isActive)return reject(409,'Choose active items owned by different plants');
  if(source.unitOfMeasure!==dest.unitOfMeasure||source.category!==dest.category)return reject(409,'Unit and inventory category must match');
  if(source.supplierPartNumber&&dest.supplierPartNumber&&source.supplierPartNumber.trim().toLowerCase()!==dest.supplierPartNumber.trim().toLowerCase())return reject(409,'Supplier part numbers differ; reconcile master data');
  if(source.unitCost===null||dest.unitCost===null||!Number.isFinite(source.unitCost)||source.unitCost<0||source.unitCost!==dest.unitCost)return reject(409,'Both item records must have the same finite unit cost; cost differences require approved valuation reconciliation');
  const value=source.unitCost*qty;
  if(!Number.isFinite(value)||value<0)return reject(409,'Transfer valuation is unsupported');
  return {unitCost:source.unitCost,transferValue:value,unit:source.unitOfMeasure};
}
export function interplantScope(scope:PlantScopeResult):Prisma.InventoryInterplantTransferWhereInput{
  if(scope.denyAccess||scope.isScoped)return {id:'__NO_CROSS_PLANT_SCOPE__'};
  if(scope.isSystemWide)return {};
  return {sourcePlantId:{in:scope.accessiblePlantIds},destinationPlantId:{in:scope.accessiblePlantIds}};
}
async function context(tx:Prisma.TransactionClient,scope:PlantScopeResult,session:SessionData,input:Input,excludeId?:string){
  if(scope.isScoped)return reject(403,'Switch to All Plants and use an account with write access to both plants');
  const rows=await tx.inventoryItem.findMany({where:{id:{in:[input.sourceItemId,input.destinationItemId]}},orderBy:{id:'asc'},include:{plant:{select:{id:true,name:true,isActive:true}}}});
  const source=rows.find(r=>r.id===input.sourceItemId),dest=rows.find(r=>r.id===input.destinationItemId);
  if(!source||!dest||!canAccessPlantStrict(scope,source.plantId)||!canAccessPlantStrict(scope,dest.plantId))return reject(404,'Transfer inventory records not found in your scope');
  if(!await canWriteInventoryPlant(scope,session,source.plantId)||!await canWriteInventoryPlant(scope,session,dest.plantId))return reject(403,'Write access to both plants required');
  if(!source.plant.isActive||!dest.plant.isActive)return reject(409,'Both plants must be active');
  const valuation=validateInterplantValuation(source,dest,input.quantity);
  for(const item of rows){
    await assertNoOpenReservations(tx,item.id);
    const other=await tx.inventoryInterplantTransfer.findFirst({where:{...(excludeId?{id:{not:excludeId}}:{}),status:{in:['pending','approved']},OR:[{sourceItemId:item.id},{destinationItemId:item.id}]},select:{id:true}});
    if(other)return reject(409,'An open inter-plant transfer already involves this item');
    if(await tx.inventoryTransfer.findFirst({where:{itemId:item.id,status:{in:['pending','in_transit']}},select:{id:true}}))return reject(409,'Resolve the open warehouse transfer first');
    // Same ordered locks for both sides. An approved transfer has a database hold.
    const locked=await tx.inventoryItem.updateMany({where:{id:item.id,updatedAt:item.updatedAt,currentStock:item.currentStock},data:{updatedAt:new Date()}});
    if(locked.count!==1)return reject(409,'Inventory changed concurrently');
  }
  const sourceBefore=await locationAvailable(tx,source,input.sourceLocationId,false,excludeId),destBefore=await locationAvailable(tx,dest,input.destinationLocationId,true,excludeId);
  if(sourceBefore<input.quantity)return reject(409,'Insufficient available stock at the source location');
  const from=await tx.inventoryLocation.findUniqueOrThrow({where:{id:input.sourceLocationId},select:{name:true}}),to=await tx.inventoryLocation.findUniqueOrThrow({where:{id:input.destinationLocationId},select:{name:true}});
  return {source,dest,sourceBefore,destBefore,from,to,valuation};
}
export async function createInterplant(scope:PlantScopeResult,session:SessionData,input:Input){
  return db.$transaction(async tx=>{
    const c=await context(tx,scope,session,input);
    const result=await tx.inventoryInterplantTransfer.create({data:{...input,...c.valuation,transferNumber:'IPT-'+randomUUID().toUpperCase(),sourcePlantId:c.source.plantId,destinationPlantId:c.dest.plantId,sourcePlantName:c.source.plant.name,destinationPlantName:c.dest.plant.name,sourceItemCode:c.source.itemCode,destinationItemCode:c.dest.itemCode,sourceItemName:c.source.name,destinationItemName:c.dest.name,sourceLocationName:c.from.name,destinationLocationName:c.to.name,requestedById:session.userId}});
    for(const plantId of [result.sourcePlantId,result.destinationPlantId])await tx.auditLog.create({data:{plantId,userId:session.userId,action:'create',entityType:'inventory_interplant_transfer',entityId:result.id,newValues:JSON.stringify({status:result.status,quantity:result.quantity,unit:result.unit,transferValue:result.transferValue})}});
    return result;
  },{isolationLevel:'Serializable'});
}
export async function actInterplant(scope:PlantScopeResult,session:SessionData,id:string,body:Record<string,unknown>){
  const action=body.action;
  if(!['approve','receive','cancel'].includes(String(action)))return reject(400,'Choose approve, receive or cancel');
  if(scope.isScoped)return reject(403,'Switch to All Plants for inter-plant custody');
  return db.$transaction(async tx=>{
    const existing=await tx.inventoryInterplantTransfer.findUnique({where:{id}});
    if(!existing||!canAccessPlantStrict(scope,existing.sourcePlantId)||!canAccessPlantStrict(scope,existing.destinationPlantId))return reject(404,'Transfer not found');
    if(!await canWriteInventoryPlant(scope,session,existing.sourcePlantId)||!await canWriteInventoryPlant(scope,session,existing.destinationPlantId))return reject(403,'Write access to both plants required');
    const expected=action==='approve'?'pending':action==='receive'?'approved':existing.status;
    if(existing.status!==expected||!['pending','approved'].includes(existing.status))return reject(409,'Transfer status changed or is terminal');
    if(action==='approve'&&body.confirmEquivalent!==true)return reject(400,'Confirm physical item equivalence and valuation');
    if(action==='receive'&&body.confirmReceived!==true)return reject(400,'Confirm full physical receipt at destination');
    if(action==='cancel'&&(typeof body.reason!=='string'||body.reason.trim().length<5||body.reason.length>2000||(existing.status==='approved'&&body.confirmReturned!==true)))return reject(400,'Document cancellation and confirm approved stock remains at source');
    let movements:{sourceMovementId?:string;destinationMovementId?:string}={};
    const now=new Date(),status=action==='approve'?'approved':action==='receive'?'completed':'cancelled';
    // Claim transition first in the same transaction: receipt removes its own hold,
    // but any failure in either movement rolls back status and both balances.
    const claim=await tx.inventoryInterplantTransfer.updateMany({where:{id,status:expected},data:{status,...(action==='approve'?{approvedById:session.userId,approvedAt:now}:action==='receive'?{receivedById:session.userId,receivedAt:now}:{cancelledById:session.userId,cancelledAt:now,cancellationReason:String(body.reason).trim()})}});
    if(claim.count!==1)return reject(409,'Transfer changed concurrently');
    if(action!=='cancel'){
      const c=await context(tx,scope,session,existing,id);
      if(c.source.plantId!==existing.sourcePlantId||c.dest.plantId!==existing.destinationPlantId||c.source.itemCode!==existing.sourceItemCode||c.dest.itemCode!==existing.destinationItemCode||c.valuation.unit!==existing.unit||c.valuation.unitCost!==existing.unitCost||c.valuation.transferValue!==existing.transferValue)return reject(409,'Item identity or valuation changed; cancel and re-request');
      if(action==='receive'){
        const beforeValue=(c.source.currentStock+c.dest.currentStock)*existing.unitCost;
        const afterSource=c.source.currentStock-existing.quantity,afterDest=c.dest.currentStock+existing.quantity;
        if(!Number.isFinite(beforeValue)||!Number.isFinite(afterSource)||!Number.isFinite(afterDest)||Math.abs((afterSource+afterDest)-(c.source.currentStock+c.dest.currentStock))>1e-9||Math.abs((afterSource+afterDest)*existing.unitCost-beforeValue)>1e-7)return reject(409,'Quantity or value precision is unsupported');
        const out=await recordLocationMovement(tx,c.source,{locationId:existing.sourceLocationId,before:c.sourceBefore,after:c.sourceBefore-existing.quantity,type:'out',actorId:session.userId,reason:'Inter-plant transfer '+existing.transferNumber,referenceType:'interplant_transfer',referenceId:id,notes:existing.equivalenceReason});
        const into=await recordLocationMovement(tx,c.dest,{locationId:existing.destinationLocationId,before:c.destBefore,after:c.destBefore+existing.quantity,type:'in',actorId:session.userId,reason:'Inter-plant transfer '+existing.transferNumber,referenceType:'interplant_transfer',referenceId:id,notes:existing.equivalenceReason,allowNew:true});
        movements={sourceMovementId:out.id,destinationMovementId:into.id};
        await tx.inventoryInterplantTransfer.update({where:{id},data:movements});
      }
    }
    for(const plantId of [existing.sourcePlantId,existing.destinationPlantId])await tx.auditLog.create({data:{plantId,userId:session.userId,action:String(action),entityType:'inventory_interplant_transfer',entityId:id,oldValues:JSON.stringify({status:expected}),newValues:JSON.stringify({status,quantity:existing.quantity,unit:existing.unit,transferValue:existing.transferValue,...movements})}});
    return tx.inventoryInterplantTransfer.findUniqueOrThrow({where:{id}});
  },{isolationLevel:'Serializable'});
}
