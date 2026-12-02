import { NextRequest,NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession,hasAnyPermission,isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { interplantScope } from '@/lib/inventory-interplant-transfer';
import { reject,relocationError } from '@/lib/inventory-relocation';
import { transferEvidenceLeg } from '@/lib/inventory-transfer-finance-review';
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
  const session=getSession(request);if(!session)return reject(401,'Not authenticated');
  if(!isAdmin(session)&&!hasAnyPermission(session,['inventory_transfers.view','inventory_transfers.approve','inventory_transfers.update']))return reject(403,'Transfer read permission required');
  const scope=await getPlantScope(request,session);if(scope.denyAccess||scope.isScoped)return reject(403,'Select All Plants');
  const {id}=await params;
  const data=await db.$transaction(async tx=>{
   const t=await tx.inventoryInterplantTransfer.findFirst({where:{AND:[{id},interplantScope(scope)]}});
   if(!t)return reject(404,'Transfer not found');
   if(t.settlementVersion!==1)return reject(409,'Legacy shipment requires independent accounting reconciliation; no history is inferred');
   const eventCount=await tx.inventoryTransitEvent.count({where:{transferId:id}});
   if(eventCount>10000)return reject(409,'Shipment has too many events for a single finance export; contact administrator');
   const events=await tx.inventoryTransitEvent.findMany({where:{transferId:id},orderBy:{sequence:'asc'}});
   const movements=await tx.stockMovement.findMany({where:{OR:[{id:t.sourceMovementId??'__NO_DISPATCH__'},{referenceType:'interplant_settlement',referenceId:{in:events.map(e=>e.id)}}]},select:{id:true,itemId:true,type:true,quantity:true,referenceType:true,referenceId:true,allocationPlantId:true,allocationLocationId:true,allocationUnit:true,allocationBefore:true,allocationAfter:true,performedById:true,createdAt:true}});
   const losses=await tx.inventoryTransitLossRequest.findMany({where:{transferId:id,status:'approved'},orderBy:{decidedAt:'asc'}});
   const rows: Array<{eventId:string;action:string;recordedAt:Date;quantity:number;movementId:string|null;financeReference:string|null} & ReturnType<typeof transferEvidenceLeg>>=[];
   if(t.dispatchedAt){
    const m=movements.find(m=>m.id===t.sourceMovementId);
    if(!m||m.quantity!==t.quantity||m.type!=='out'||m.itemId!==t.sourceItemId)return reject(409,'Dispatch evidence is incomplete');
    rows.push({eventId:t.id+':dispatch',action:'dispatch',recordedAt:t.dispatchedAt,quantity:t.quantity,movementId:m.id,financeReference:null,...transferEvidenceLeg('dispatch',t.quantity,t.unitCost)});
   }
   for(const e of events){
    const m=movements.find(m=>m.referenceType==='interplant_settlement'&&m.referenceId===e.id);
    const loss=losses.find(l=>l.id===e.id);
    if((e.action==='receipt'||e.action==='return')&&(!m||m.type!=='in'||m.quantity!==e.quantity))return reject(409,'Receipt or return evidence is incomplete');
    if(e.action==='writeoff'&&(!loss||!loss.financeReference||loss.quantity!==e.quantity))return reject(409,'Loss approval evidence is incomplete');
    rows.push({eventId:e.id,action:e.action,recordedAt:e.createdAt,quantity:e.quantity,movementId:m?.id??null,financeReference:loss?.financeReference??null,...transferEvidenceLeg(e.action,e.quantity,t.unitCost)});
   }
   const totals=rows.reduce((a,r)=>({sourceDelta:a.sourceDelta+r.sourceDelta,transitDelta:a.transitDelta+r.transitDelta,destinationDelta:a.destinationDelta+r.destinationDelta,lossDelta:a.lossDelta+r.lossDelta}),{sourceDelta:0,transitDelta:0,destinationDelta:0,lossDelta:0});
   if(!Object.values(totals).every(Number.isFinite)||Math.abs(totals.transitDelta-t.remainingValue)>1e-7||Math.abs(totals.sourceDelta+totals.transitDelta+totals.destinationDelta+totals.lossDelta)>1e-7)return reject(409,'Finance evidence totals require reconciliation');
   return {formatVersion:1,generatedAt:new Date(),transferNumber:t.transferNumber,transferId:t.id,status:t.status,sourcePlantId:t.sourcePlantId,destinationPlantId:t.destinationPlantId,sourceItemCode:t.sourceItemCode,destinationItemCode:t.destinationItemCode,unit:t.unit,unitCost:t.unitCost,quantity:t.quantity,custodyRevision:t.custodyRevision,remainingValue:t.remainingValue,currency:null,ledgerPosted:false,rows,totals,notice:'Recorded inventory subledger evidence only. Account mapping, currency and entity boundaries require external finance validation. No general-ledger journal is created.'};
  },{isolationLevel:'RepeatableRead'});
  return NextResponse.json({success:true,data},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
}
