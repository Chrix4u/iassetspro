import { NextRequest,NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession,hasPermission,isAdmin } from '@/lib/auth';
import { getPlantScope,canAccessPlantStrict } from '@/lib/plant-scope';
import { parseInterplantRequest } from '@/lib/inventory-interplant-transfer';
import { registeredInventoryLocation } from '@/lib/inventory-location-ownership';
import { reject,relocationError } from '@/lib/inventory-relocation';
import { previewTransferCost } from '@/lib/inventory-transfer-finance-review';
export async function POST(request:NextRequest){
 try{
  const session=getSession(request);if(!session)return reject(401,'Not authenticated');
  if(!isAdmin(session)&&!hasPermission(session,'inventory_transfers.create'))return reject(403,'Transfer creation permission required');
  const scope=await getPlantScope(request,session);if(scope.denyAccess||scope.isScoped)return reject(403,'Select All Plants');
  const input=parseInterplantRequest(await request.json().catch(()=>null));
  const data=await db.$transaction(async tx=>{
   const items=await tx.inventoryItem.findMany({where:{id:{in:[input.sourceItemId,input.destinationItemId]}},include:{plant:{select:{isActive:true}}}});
   const source=items.find(i=>i.id===input.sourceItemId),dest=items.find(i=>i.id===input.destinationItemId);
   if(!source||!dest||!canAccessPlantStrict(scope,source.plantId)||!canAccessPlantStrict(scope,dest.plantId))return reject(404,'Inventory records not found');
   if(!source.plant.isActive||!dest.plant.isActive)return reject(409,'Both plants must be active');
   await registeredInventoryLocation(tx,input.sourceLocationId,source.plantId);
   await registeredInventoryLocation(tx,input.destinationLocationId,dest.plantId);
   const bucket=await tx.inventoryStockAllocation.findFirst({where:{itemId:source.id,locationId:input.sourceLocationId,plantId:source.plantId,isActive:true,unitOfMeasure:source.unitOfMeasure}});
   if(!bucket||!Number.isFinite(bucket.availableQty)||bucket.availableQty<input.quantity)return reject(409,'Insufficient recorded source-location stock');
   return {...previewTransferCost(source,dest,input.quantity),sourceItemCode:source.itemCode,destinationItemCode:dest.itemCode,sourceRevision:source.updatedAt,destinationRevision:dest.updatedAt};
  },{isolationLevel:'RepeatableRead'});
  return NextResponse.json({success:true,data});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
}
