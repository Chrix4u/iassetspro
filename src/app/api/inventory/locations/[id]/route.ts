import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { canReadInventoryLocations, inventoryLocationWhere, validateLocationOwner, parseLocationFields } from '@/lib/inventory-location-ownership';
import { reject, relocationError } from '@/lib/inventory-relocation';

const failure=(error:unknown)=>{const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not process inventory location':message},{status});};
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!canReadInventoryLocations(session))return reject(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
    const {id}=await params,ids=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
    const location=await db.inventoryLocation.findFirst({where:{AND:[{id},inventoryLocationWhere(scope)]},include:{plant:{select:{id:true,name:true,code:true}},createdBy:{select:{id:true,fullName:true}},items:{take:20,...(scope.isSystemWide?{}:{where:{plantId:{in:ids}}}),select:{id:true,itemCode:true,name:true,currentStock:true,unitOfMeasure:true,plantId:true,isActive:true}}}});
    if(!location)return reject(404,'Location not found in selected plant');
    return NextResponse.json({success:true,data:location});
  }catch(error){return failure(error);}
}
async function update(request:NextRequest,params:Promise<{id:string}>,deactivate=false){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!isAdmin(session)&&!hasPermission(session,deactivate?'inventory_locations.delete':'inventory_locations.update'))return reject(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
    const body=deactivate?{isActive:false}:await request.json().catch(()=>null);
    if(!body||typeof body!=='object')return reject(400,'Location details required');
    const {id}=await params;
    const result=await db.$transaction(async tx=>{
      const existing=await tx.inventoryLocation.findFirst({where:{AND:[{id},inventoryLocationWhere(scope)]}});
      if(!existing)return reject(404,'Location not found in selected plant');
      const claim=existing.plantId===null;
      const plantId=claim?body.plantId:existing.plantId;
      if(typeof plantId!=='string'||!plantId)return reject(409,'Confirm location plant ownership first');
      if(!(await canWriteInventoryPlant(scope,session,plantId)))return reject(403,'Plant write access required');
      if(claim){
        if(body.confirmOwnership!==true||deactivate)return reject(400,'Confirm verified physical plant ownership');
        await validateLocationOwner(tx,plantId,id);
      }else if(body.plantId!==undefined&&body.plantId!==plantId)return reject(409,'Location plant ownership cannot be reassigned');
      const fields=parseLocationFields(body);
      if(fields.isActive===false){
        if(await tx.inventoryStockAllocation.findFirst({where:{locationId:id},select:{id:true}}))return reject(409,'Relocate assigned inventory before deactivating this location');
        if(await tx.inventoryTransfer.findFirst({where:{OR:[{fromLocationId:id},{toLocationId:id}],status:{in:['pending','in_transit']}},select:{id:true}})||await tx.inventoryInterplantTransfer.findFirst({where:{OR:[{sourceLocationId:id},{destinationLocationId:id}],status:{in:['pending','approved','in_transit']}},select:{id:true}}))return reject(409,'Resolve open transfers before deactivation');
        if(await tx.receivingRecord.findFirst({where:{stockLocationId:id,custodyStatus:{in:['quarantined','in_repair']}},select:{id:true}})||await tx.sparePartReturn.findFirst({where:{stockLocationId:id,status:{notIn:['returned_to_store','disposed','rejected']}},select:{id:true}}))return reject(409,'Resolve open return and receiving custody before deactivation');
      }
      const updated=await tx.inventoryLocation.updateMany({where:{id,plantId:existing.plantId},data:{...fields,plantId}});
      if(updated.count!==1)return reject(409,'Location changed concurrently');
      // Keep the legacy human-readable location label aligned with the registered ID.
      if(typeof fields.name==='string'&&fields.name!==existing.name)await tx.inventoryItem.updateMany({where:{locationId:id,plantId},data:{location:fields.name}});
      await tx.auditLog.create({data:{userId:session.userId,plantId,action:claim?'confirm_ownership':deactivate?'delete':'update',entityType:'inventory_location',entityId:id,oldValues:JSON.stringify({code:existing.code,plantId:existing.plantId}),newValues:JSON.stringify({...fields,plantId,ownershipConfirmed:claim})}});
      return tx.inventoryLocation.findUniqueOrThrow({where:{id},include:{plant:{select:{id:true,name:true,code:true}}}});
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data:result});
  }catch(error){return failure(error);}
}
export async function PUT(request:NextRequest,{params}:{params:Promise<{id:string}>}){return update(request,params);}
export async function DELETE(request:NextRequest,{params}:{params:Promise<{id:string}>}){return update(request,params,true);}
