import { locationAvailable,recordLocationMovement } from '@/lib/inventory-location-movement';
import { inventoryAvailableClaim, inventoryMovementLocation } from '@/lib/inventory-available-claim';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { reject, relocationError } from '@/lib/inventory-relocation';
import { assertNoOpenReservations } from '@/lib/inventory-reservation-guards';
import { parseInventoryCount } from '@/lib/inventory-adjustment-count';
const include={item:{select:{id:true,name:true,itemCode:true}},createdBy:{select:{id:true,fullName:true}},approvedBy:{select:{id:true,fullName:true}}} as const;
function response(status:number,error:string){return NextResponse.json({success:false,error},{status});}
export async function PUT(request:NextRequest,{params}:{params:Promise<{id:string}>}) {
  try{
    const session=getSession(request);
    if(!session)return response(401,'Not authenticated');
    if(!isAdmin(session)&&!hasPermission(session,'inventory_adjustments.approve'))return response(403,'Adjustment approval permission required');
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return response(403,'Access denied');
    const {id}=await params,body=await request.json().catch(()=>null);
    if(!body||!['approve','reject'].includes(body.action))return response(400,'Choose approve or reject');
    const result=await db.$transaction(async tx=>{
      const record=await tx.inventoryAdjustment.findUnique({where:{id},include:{item:true}});
      if(!record)return reject(404,'Adjustment not found');
      const item=record.item;
      if(!(await canWriteInventoryPlant(scope,session,item.plantId)))return reject(403,'Plant write access required');
      if(record.status!=='pending')return reject(409,'Adjustment already reviewed');
      const notes=typeof body.notes==='string'?body.notes.trim().slice(0,2000):'';
      const status=body.action==='approve'?'approved':'rejected';
      if(status==='approved'){
        await assertNoOpenReservations(tx,item.id);
        if(record.allocationMode==='aggregate'&&await tx.inventoryStockAllocation.count({where:{itemId:item.id}})>1)return reject(409,'Reject aggregate count and submit location-specific counts');
        if(record.expectedStock===null||record.countedStock===null||!record.expectedItemUpdatedAt)return reject(409,'Legacy adjustment has no verified count snapshot. Reject and submit a new physical count.');
        const reviewed=parseInventoryCount({itemId:item.id,type:record.type,expectedStock:record.expectedStock,countedStock:record.countedStock,reason:record.reason});
        if(reviewed.quantity!==record.quantity||!item.isActive||item.updatedAt.getTime()!==record.expectedItemUpdatedAt.getTime())return reject(409,'Inventory changed after this count; reject and recount');
        if(record.allocationMode==='location'){
          if(!record.expectedLocationId)return reject(409,'Count location missing');
          const observed=await locationAvailable(tx,item,record.expectedLocationId);
          if(observed!==record.expectedStock)return reject(409,'Location stock changed; reject and recount');
          await recordLocationMovement(tx,item,{locationId:record.expectedLocationId,before:record.expectedStock,after:record.countedStock,type:'adjustment',actorId:session.userId,reason:record.reason,referenceType:'adjustment',referenceId:id,notes:notes||null});
        }else{
        if(item.currentStock!==record.expectedStock||item.locationId!==record.expectedLocationId)return reject(409,'Inventory changed after this count; reject and recount');
        const changed=await tx.inventoryItem.updateMany(inventoryAvailableClaim(item,record.countedStock));
        if(changed.count!==1)return reject(409,'Inventory changed concurrently; recount required');
        await tx.stockMovement.create({data:{...inventoryMovementLocation(item),itemId:item.id,type:'adjustment',quantity:record.quantity,previousStock:record.expectedStock,newStock:record.countedStock,reason:record.reason,referenceType:'adjustment',referenceId:id,performedById:session.userId,notes:notes||null}});
        }
      }
      const claim=await tx.inventoryAdjustment.updateMany({where:{id,status:'pending'},data:{status,approvedById:session.userId,approvedAt:new Date(),...(notes?{notes:[record.notes,notes].filter(Boolean).join('\n')}: {})}});
      if(claim.count!==1)return reject(409,'Adjustment changed concurrently');
      await tx.auditLog.create({data:{userId:session.userId,plantId:item.plantId,action:'update',entityType:'inventory_adjustment',entityId:id,oldValues:JSON.stringify({status:record.status,currentStock:item.currentStock,locationId:item.locationId}),newValues:JSON.stringify({status,type:record.type,quantity:record.quantity,currentStock:status==='approved'?(record.allocationMode==='location'?item.currentStock+record.countedStock!-record.expectedStock!:record.countedStock):item.currentStock,locationId:record.expectedLocationId,allocationMode:record.allocationMode,notes:notes||null})}});
      return tx.inventoryAdjustment.findUniqueOrThrow({where:{id},include});
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data:result});
  }catch(error){const {status,message}=relocationError(error);return response(status,status===500?'Could not process inventory adjustment':message);}
}
