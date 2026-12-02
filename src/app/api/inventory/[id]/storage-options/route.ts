import { NextRequest,NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession,hasAnyPermission,isAdmin } from '@/lib/auth';
import { getPlantScope,canAccessPlantStrict } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { isResourceStoreActor } from '@/lib/resource-request-approval';
import { reject,relocationError } from '@/lib/inventory-relocation';

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
  const session=getSession(request);if(!session)return reject(401,'Not authenticated');
  if(!isAdmin(session)&&!isResourceStoreActor(session,'repair_material_requests.update')&&!hasAnyPermission(session,['spare_part_returns.update','inventory.stock_in','inventory.stock_out','inventory.reserve','inventory.manage']))return reject(403,'Store custody permission required');
  const scope=await getPlantScope(request,session),{id}=await params;
  const item=await db.inventoryItem.findUnique({where:{id},select:{id:true,plantId:true,locationId:true,isActive:true,unitOfMeasure:true,stockAllocations:{select:{locationId:true,availableQty:true,plantId:true,isActive:true}}}});
  if(!item||!canAccessPlantStrict(scope,item.plantId))return reject(404,'Inventory item not found');
  if(!(await canWriteInventoryPlant(scope,session,item.plantId)))return reject(403,'Plant write access required');
  const locations=item.locationId&&item.isActive?await db.inventoryLocation.findMany({where:{plantId:item.plantId,isActive:true},select:{id:true,name:true,code:true},orderBy:{name:'asc'}}):[];
  return NextResponse.json({success:true,data:{primaryLocationId:item.locationId,unit:item.unitOfMeasure,locations:locations.map(l=>({...l,availableQty:item.stockAllocations.find(a=>a.locationId===l.id&&a.plantId===item.plantId&&a.isActive)?.availableQty??0,allocated:item.stockAllocations.some(a=>a.locationId===l.id&&a.plantId===item.plantId&&a.isActive)}))}});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not load storage choices':message},{status});}
}
