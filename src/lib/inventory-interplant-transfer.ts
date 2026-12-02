import { randomUUID } from 'node:crypto';
import type { Prisma, InventoryInterplantTransfer } from '@prisma/client';
import { db } from '@/lib/db';
import { isAdmin,hasPermission,type SessionData } from '@/lib/auth';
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
async function context(tx:Prisma.TransactionClient,scope:PlantScopeResult,session:SessionData,input:Input,excludeId?:string,alreadyDispatched=false){
  if(scope.isScoped)return reject(403,'Switch to All Plants and use an account with write access to both plants');
  const rows=await tx.inventoryItem.findMany({where:{id:{in:[input.sourceItemId,input.destinationItemId]}},orderBy:{id:'asc'},include:{plant:{select:{id:true,name:true,isActive:true}}}});
  const source=rows.find(r=>r.id===input.sourceItemId),dest=rows.find(r=>r.id===input.destinationItemId);
  if(!source||!dest||!canAccessPlantStrict(scope,source.plantId)||!canAccessPlantStrict(scope,dest.plantId))return reject(404,'Transfer inventory records not found in your scope');
  if(!await canWriteInventoryPlant(scope,session,source.plantId)||!await canWriteInventoryPlant(scope,session,dest.plantId))return reject(403,'Write access to both plants required');
  if(!source.plant.isActive||!dest.plant.isActive)return reject(409,'Both plants must be active');
  const valuation=validateInterplantValuation(source,dest,input.quantity);
  for(const item of rows){
    await assertNoOpenReservations(tx,item.id);
    const other=await tx.inventoryInterplantTransfer.findFirst({where:{...(excludeId?{id:{not:excludeId}}:{}),status:{in:['pending','approved','in_transit']},OR:[{sourceItemId:item.id},{destinationItemId:item.id}]},select:{id:true}});
    if(other)return reject(409,'An open inter-plant transfer already involves this item');
    if(await tx.inventoryTransfer.findFirst({where:{itemId:item.id,status:{in:['pending','in_transit']}},select:{id:true}}))return reject(409,'Resolve the open warehouse transfer first');
    // Same ordered locks for both sides. An approved transfer has a database hold.
    const locked=await tx.inventoryItem.updateMany({where:{id:item.id,updatedAt:item.updatedAt,currentStock:item.currentStock},data:{updatedAt:new Date()}});
    if(locked.count!==1)return reject(409,'Inventory changed concurrently');
  }
  const sourceBefore=await locationAvailable(tx,source,input.sourceLocationId,false,excludeId),destBefore=await locationAvailable(tx,dest,input.destinationLocationId,true,excludeId);
  if(!alreadyDispatched&&sourceBefore<input.quantity)return reject(409,'Insufficient available stock at the source location');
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
  if(!['approve','dispatch','receive','cancel','report','recover'].includes(String(action)))return reject(400,'Invalid transfer custody action');
  if(scope.isScoped)return reject(403,'Switch to All Plants for inter-plant custody');
  return db.$transaction(async tx=>{
    const existing=await tx.inventoryInterplantTransfer.findUnique({where:{id}});
    if(!existing||!canAccessPlantStrict(scope,existing.sourcePlantId)||!canAccessPlantStrict(scope,existing.destinationPlantId))return reject(404,'Transfer not found');
    if(!await canWriteInventoryPlant(scope,session,existing.sourcePlantId)||!await canWriteInventoryPlant(scope,session,existing.destinationPlantId))return reject(403,'Write access to both plants required');
    const expected=action==='approve'?'pending':action==='dispatch'?'approved':['receive','report','recover'].includes(String(action))?'in_transit':existing.status;
    if(existing.status!==expected||!['pending','approved','in_transit'].includes(existing.status))return reject(409,'Transfer status changed, dispatch is required, or transfer is terminal');
    if(action==='approve'&&body.confirmEquivalent!==true)return reject(400,'Confirm physical item equivalence and valuation');
    if(action==='dispatch'&&body.confirmDispatched!==true)return reject(400,'Confirm the full quantity has physically left source custody');
    if(action==='receive'&&body.confirmReceived!==true)return reject(400,'Confirm the quantity physically received in serviceable condition');
    if(action==='cancel'&&(typeof body.reason!=='string'||body.reason.trim().length<5||body.reason.length>2000||(existing.status!=='pending'&&body.confirmReturned!==true)))return reject(400,'Document cancellation and confirm the full quantity is physically at the source');
    const dispatched=existing.status==='in_transit';
    if(dispatched&&(!existing.dispatchedAt||!existing.sourceMovementId))return reject(409,'Dispatch evidence missing; reconcile custody');
    if(dispatched)return settleTransit(tx,scope,session,existing,body);
    const c=action==='cancel'&&!dispatched?null:await context(tx,scope,session,existing,id,dispatched);
    if(c&&(c.source.plantId!==existing.sourcePlantId||c.dest.plantId!==existing.destinationPlantId||c.source.itemCode!==existing.sourceItemCode||c.dest.itemCode!==existing.destinationItemCode||c.valuation.unit!==existing.unit||c.valuation.unitCost!==existing.unitCost||c.valuation.transferValue!==existing.transferValue))return reject(409,'Item identity or valuation changed; reconcile custody');
    let movements:{sourceMovementId?:string;destinationMovementId?:string;returnMovementId?:string}={};
    const now=new Date(),status=action==='approve'?'approved':action==='dispatch'?'in_transit':action==='receive'?'completed':'cancelled';
    const claim=await tx.inventoryInterplantTransfer.updateMany({where:{id,status:expected},data:{status,...(action==='dispatch'?{remainingValue:existing.transferValue}:{}),...(action==='approve'?{approvedById:session.userId,approvedAt:now}:action==='dispatch'?{dispatchedById:session.userId,dispatchedAt:now}:action==='receive'?{receivedById:session.userId,receivedAt:now}:{cancelledById:session.userId,cancelledAt:now,cancellationReason:String(body.reason).trim()})}});
    if(claim.count!==1)return reject(409,'Transfer changed concurrently');
    if(c&&action==='dispatch'){
      const after=c.sourceBefore-existing.quantity;
      if(c.sourceBefore-after!==existing.quantity)return reject(409,'Dispatch quantity precision is unsupported');
      const out=await recordLocationMovement(tx,c.source,{locationId:existing.sourceLocationId,before:c.sourceBefore,after,type:'out',actorId:session.userId,reason:'Inter-plant dispatch '+existing.transferNumber,referenceType:'interplant_transfer',referenceId:id,notes:existing.equivalenceReason,ignoreInterplantId:id});
      movements={sourceMovementId:out.id};
    }
    if(Object.keys(movements).length)await tx.inventoryInterplantTransfer.update({where:{id},data:movements});
    for(const plantId of [existing.sourcePlantId,existing.destinationPlantId])await tx.auditLog.create({data:{plantId,userId:session.userId,action:String(action),entityType:'inventory_interplant_transfer',entityId:id,oldValues:JSON.stringify({status:expected,inTransitQuantity:dispatched?existing.quantity:0}),newValues:JSON.stringify({status,quantity:existing.quantity,unit:existing.unit,transferValue:existing.transferValue,inTransitQuantity:status==='in_transit'?existing.quantity:0,inTransitValue:status==='in_transit'?existing.transferValue:0,...movements})}});
    return tx.inventoryInterplantTransfer.findUniqueOrThrow({where:{id}});
  },{isolationLevel:'Serializable'});
}

type TransitHeader=InventoryInterplantTransfer;
// Full legacy calls are accepted only before any settlement. Explicit partial
// actions require a stable operation ID and observed revision to stop replays.
async function settleTransit(tx:Prisma.TransactionClient,scope:PlantScopeResult,session:SessionData,existing:TransitHeader,body:Record<string,unknown>){
 const action=body.action;
 if(existing.settlementVersion!==1)return reject(409,'Legacy transit requires reconciliation');
 const remaining=existing.quantity-existing.receivedQuantity-existing.returnedQuantity-existing.writtenOffQuantity;
 const explicit=body.quantity!==undefined||body.operationId!==undefined||body.expectedRevision!==undefined;
 if(explicit){
  if(typeof body.operationId!=='string'||! /^[0-9a-f-]{36}$/i.test(body.operationId)||body.expectedRevision!==existing.custodyRevision)return reject(409,'Refresh shipment custody before submitting a new operation');
 }else if(existing.custodyRevision!==0||action==='report'||action==='recover')return reject(400,'Explicit quantity, operation ID and current custody revision required');
 const qty=explicit?body.quantity:remaining;
 if(typeof qty!=='number'||!Number.isFinite(qty)||qty<=0||qty>remaining)return reject(400,'Enter a positive quantity within remaining custody');
 if(action==='report'||action==='recover'){
  if(typeof body.reason!=='string'||body.reason.trim().length<10||body.reason.length>2000)return reject(400,'Document the physical evidence and reconciliation notes');
 }
 let got=existing.receivedQuantity,returned=existing.returnedQuantity,writtenOff=existing.writtenOffQuantity,exception=existing.exceptionQuantity,condition=existing.exceptionType;
 let eventAction:string,eventCondition:string|null=null;
 if(action==='receive'||action==='cancel'){
  if(qty>remaining-exception)return reject(409,'Resolve reported discrepancies before posting these quantities');
  if(action==='receive'){got+=qty;eventAction='receipt';}
  else{returned+=qty;eventAction='return';}
 }else if(action==='report'){
  if(!['missing','damaged'].includes(String(body.condition)))return reject(400,'Choose missing or damaged');
  if(exception!==0&&condition!==body.condition)return reject(409,'Resolve existing discrepancy type before reporting another type');
  if(qty>remaining-exception)return reject(409,'Discrepancy exceeds unresolved shipment custody');
  exception+=qty;condition=String(body.condition);eventCondition=condition;eventAction='report';
 }else if(action==='recover'){
  if(body.confirmRecovered!==true||qty>exception||!condition)return reject(409,'Confirm verified physical recovery within the reported discrepancy');
  eventCondition=condition;exception-=qty;if(exception===0)condition=null;eventAction='recover';
 }else if(action==='writeoff'){
  if(!condition||qty>exception)return reject(409,'Write-off exceeds reported discrepancy');
  eventCondition=condition;exception-=qty;writtenOff+=qty;if(exception===0)condition=null;eventAction='writeoff';
 }else return reject(409,'Invalid action for dispatched custody');
 const next=existing.quantity-got-returned-writtenOff;
 if(next<0||exception<0||exception>next||!Number.isFinite(next*existing.unitCost)||((action==='receive'||action==='cancel')&&remaining-next!==qty))return reject(409,'Quantity precision is unsupported');
 const c=await context(tx,scope,session,existing,existing.id,true);
 if(c.source.plantId!==existing.sourcePlantId||c.dest.plantId!==existing.destinationPlantId||c.source.itemCode!==existing.sourceItemCode||c.dest.itemCode!==existing.destinationItemCode||c.valuation.unit!==existing.unit||c.valuation.unitCost!==existing.unitCost)return reject(409,'Inventory identity or cost changed; reconcile before proceeding');
 const revision=existing.custodyRevision+1;
 const claim=await tx.inventoryInterplantTransfer.updateMany({where:{id:existing.id,status:'in_transit',custodyRevision:existing.custodyRevision},data:{receivedQuantity:got,returnedQuantity:returned,writtenOffQuantity:writtenOff,exceptionQuantity:exception,exceptionType:condition,remainingValue:next*existing.unitCost,custodyRevision:revision}});
 if(claim.count!==1)return reject(409,'Shipment changed concurrently');
 const event=await tx.inventoryTransitEvent.create({data:{id:explicit?String(body.operationId):randomUUID(),transferId:existing.id,sequence:revision,action:eventAction,quantity:qty,condition:eventCondition,reason:typeof body.reason==='string'&&body.reason.trim().length>=5?body.reason.trim().slice(0,2000):'Confirmed serviceable physical receipt',actorId:session.userId}});
 const movementIds:{destinationMovementId?:string;returnMovementId?:string}={};
 if(eventAction==='receipt'||eventAction==='return'){
  const receipt=eventAction==='receipt',item=receipt?c.dest:c.source,before=receipt?c.destBefore:c.sourceBefore,after=before+qty;
  if(after-before!==qty)return reject(409,'Stock quantity precision is unsupported');
  const movement=await recordLocationMovement(tx,item,{locationId:receipt?existing.destinationLocationId:existing.sourceLocationId,before,after,type:'in',actorId:session.userId,reason:'Inter-plant '+eventAction+' '+existing.transferNumber,referenceType:'interplant_settlement',referenceId:event.id,notes:event.reason,allowNew:receipt,ignoreInterplantId:existing.id});
  if(receipt)movementIds.destinationMovementId=movement.id;else movementIds.returnMovementId=movement.id;
 }
 const now=new Date(),status=next===0?(got+writtenOff>0?'completed':'cancelled'):'in_transit';
 const result=await tx.inventoryInterplantTransfer.update({where:{id:existing.id},data:{...movementIds,status,...(eventAction==='receipt'?{receivedAt:now,receivedById:session.userId}:{}),...(status==='cancelled'?{cancelledAt:now,cancelledById:session.userId,cancellationReason:event.reason}:{})}});
 for(const plantId of [existing.sourcePlantId,existing.destinationPlantId])await tx.auditLog.create({data:{plantId,userId:session.userId,action:String(action),entityType:'inventory_interplant_transfer',entityId:existing.id,oldValues:JSON.stringify({remaining,exceptionQuantity:existing.exceptionQuantity}),newValues:JSON.stringify({status,eventId:event.id,eventAction,quantity:qty,remaining:next,exceptionQuantity:exception,remainingValue:result.remainingValue,...movementIds})}});
 return result;
}

export async function reviewTransitLoss(scope:PlantScopeResult,session:SessionData,id:string,body:Record<string,unknown>){
 if(scope.denyAccess||scope.isScoped)return reject(403,'Select All Plants');
 const action=body.action;
 if(!['request','approve','reject'].includes(String(action)))return reject(400,'Invalid loss disposition action');
 if(action==='request'?!isAdmin(session)&&!hasPermission(session,'inventory_transfers.update'):!isAdmin(session))return reject(403,'Separate administrator review is required for loss disposition');
 return db.$transaction(async tx=>{
  const transfer=await tx.inventoryInterplantTransfer.findUnique({where:{id}});
  if(!transfer||!canAccessPlantStrict(scope,transfer.sourcePlantId)||!canAccessPlantStrict(scope,transfer.destinationPlantId))return reject(404,'Shipment not found');
  if(!await canWriteInventoryPlant(scope,session,transfer.sourcePlantId)||!await canWriteInventoryPlant(scope,session,transfer.destinationPlantId))return reject(403,'Write authority at both plants required');
  if(action==='request'){
   if(transfer.status!=='in_transit'||!transfer.exceptionType||body.expectedRevision!==transfer.custodyRevision)return reject(409,'Refresh the reported shipment discrepancy');
   const qty=body.quantity;
   if(typeof qty!=='number'||!Number.isFinite(qty)||qty<=0||qty>transfer.exceptionQuantity||typeof body.evidence!=='string'||body.evidence.trim().length<10||body.evidence.length>2000)return reject(400,'Document unrecoverable quantity and physical investigation evidence');
   const result=await tx.inventoryTransitLossRequest.create({data:{id:randomUUID(),transferId:id,expectedRevision:transfer.custodyRevision,quantity:qty,condition:transfer.exceptionType,bookValue:qty*transfer.unitCost,evidence:body.evidence.trim(),requestedById:session.userId}});
   for(const plantId of [transfer.sourcePlantId,transfer.destinationPlantId])await tx.auditLog.create({data:{plantId,userId:session.userId,action:'request_loss_disposition',entityType:'inventory_interplant_transfer',entityId:id,newValues:JSON.stringify({lossRequestId:result.id,quantity:qty,bookValue:result.bookValue})}});
   return result;
  }
  if(typeof body.requestId!=='string'||typeof body.decisionNotes!=='string'||body.decisionNotes.trim().length<10||body.decisionNotes.length>2000)return reject(400,'Document the disposition decision');
  const loss=await tx.inventoryTransitLossRequest.findFirst({where:{id:body.requestId,transferId:id,status:'pending'}});
  if(!loss)return reject(409,'Pending loss request not found');
  if(loss.requestedById===session.userId)return reject(403,'The requester cannot approve or reject their own loss disposition');
  const approve=action==='approve';
  if(approve&&(body.confirmFinanceApproval!==true||typeof body.financeReference!=='string'||body.financeReference.trim().length<5||body.financeReference.length>200||transfer.custodyRevision!==loss.expectedRevision||transfer.exceptionType!==loss.condition||transfer.exceptionQuantity<loss.quantity))return reject(409,'Current custody revision and external finance approval reference are required');
  const reference=approve?String(body.financeReference).trim():null;
  const claim=await tx.inventoryTransitLossRequest.updateMany({where:{id:loss.id,status:'pending'},data:{status:approve?'approved':'rejected',decidedById:session.userId,decidedAt:new Date(),decisionNotes:body.decisionNotes.trim(),financeReference:reference}});
  if(claim.count!==1)return reject(409,'Loss request already decided');
  if(approve){
   // Use a UUID operation ID for loss requests too; approved request and event
   // are transactionally linked. No GL entry or physical stock credit.
   await settleTransit(tx,scope,session,transfer,{action:'writeoff',operationId:loss.id,expectedRevision:loss.expectedRevision,quantity:loss.quantity,reason:'Finance approval '+reference+' — '+body.decisionNotes.trim()});
  }
  for(const plantId of [transfer.sourcePlantId,transfer.destinationPlantId])await tx.auditLog.create({data:{plantId,userId:session.userId,action:approve?'approve_loss_disposition':'reject_loss_disposition',entityType:'inventory_interplant_transfer',entityId:id,newValues:JSON.stringify({lossRequestId:loss.id,quantity:loss.quantity,bookValue:loss.bookValue,financeReference:reference})}});
  return tx.inventoryTransitLossRequest.findUniqueOrThrow({where:{id:loss.id}});
 },{isolationLevel:'Serializable'});
}
