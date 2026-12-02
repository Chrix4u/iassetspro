import { NextRequest,NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession,hasPermission,isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { inventoryLocationWhere } from '@/lib/inventory-location-ownership';
import { reject,relocationError } from '@/lib/inventory-relocation';
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
  const session=getSession(request);if(!session)return reject(401,'Not authenticated');
  if(!isAdmin(session)&&!hasPermission(session,'inventory.manage'))return reject(403,'Inventory management permission required');
  const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
  const {id}=await params,body=await request.json().catch(()=>null);
  if(!body||typeof body.itemId!=='string'||!body.itemId||body.confirmEmpty!==true||typeof body.reason!=='string'||body.reason.trim().length<5||body.reason.length>1000)return reject(400,'Confirm the empty secondary allocation and document a reason');
  const data=await db.$transaction(async tx=>{
   const location=await tx.inventoryLocation.findFirst({where:{AND:[{id},inventoryLocationWhere(scope)]}});
   if(!location?.plantId)return reject(404,'Registered location not found');
   if(!await canWriteInventoryPlant(scope,session,location.plantId))return reject(403,'Plant write access required');
   const item=await tx.inventoryItem.findFirst({where:{id:body.itemId,plantId:location.plantId}});
   if(!item)return reject(404,'Inventory item not found');
   const allocation=await tx.inventoryStockAllocation.findFirst({where:{itemId:item.id,locationId:id,plantId:item.plantId}});
   if(!allocation||allocation.availableQty!==0||item.locationId===id)return reject(409,'Only an empty secondary allocation can be retired');
   const result=await tx.inventoryAllocationRetirement.create({data:{itemId:item.id,itemCode:item.itemCode,locationId:id,plantId:item.plantId,unit:item.unitOfMeasure,allocationId:allocation.id,actorId:session.userId,reason:body.reason.trim()}});
   await tx.auditLog.create({data:{userId:session.userId,plantId:item.plantId,action:'retire_empty_allocation',entityType:'inventory_item',entityId:item.id,newValues:JSON.stringify({locationId:id,retirementId:result.id,quantity:0,reason:result.reason})}});
   return result;
  },{isolationLevel:'Serializable'});
  return NextResponse.json({success:true,data},{status:201});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not retire allocation':message},{status});}
}
