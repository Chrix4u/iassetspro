import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { parseRelocation, reject, relocationError, validateRelocation,validateAllocatedTransfer } from '@/lib/inventory-relocation';
const includeTransfer={item:{select:{id:true,name:true,itemCode:true}},fromLocation:{select:{id:true,name:true,code:true}},toLocation:{select:{id:true,name:true,code:true}},requestedBy:{select:{id:true,fullName:true}},approvedBy:{select:{id:true,fullName:true}}} as const;
export async function PUT(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    const body=await request.json().catch(()=>null),action=body?.action;
    if(!['approve','complete','cancel'].includes(action))return NextResponse.json({success:false,error:'Choose approve, complete or cancel'},{status:400});
    if(!isAdmin(session)&&!hasPermission(session,action==='approve'?'inventory_transfers.approve':'inventory_transfers.update'))return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
    const {id}=await params;
    const result=await db.$transaction(async tx=>{
      const existing=await tx.inventoryTransfer.findUnique({where:{id},include:{item:true}});
      if(!existing)return reject(404,'Transfer not found');
      const item=existing.item;
      if(!(await canWriteInventoryPlant(scope,session,item.plantId)))return reject(403,'Plant write access required');
      const allowed=action==='approve'?existing.status==='pending':action==='complete'?existing.status==='in_transit':['pending','in_transit'].includes(existing.status);
      if(!allowed)return reject(409,'Transfer is not in the required status');
      if(action==='approve'&&await tx.inventoryInterplantTransfer.findFirst({where:{status:{in:['approved','in_transit']},OR:[{sourceItemId:item.id},{destinationItemId:item.id}]},select:{id:true}}))return reject(409,'Complete or cancel the approved inter-plant transfer first');
      const status=action==='approve'?'in_transit':action==='complete'?'completed':'cancelled';
      if(existing.allocationMode==='allocated'&&action==='cancel'&&existing.status==='in_transit'&&body.confirmReturned!==true)return reject(400,'Confirm that all stock remains at or has returned to the source');
      if(action!=='cancel'){
        if(action==='complete'&&body.confirmReceived!==true)return reject(400,'Confirm physical receipt of the entire stock before completion');
        const input=parseRelocation(existing);
        if(existing.allocationMode==='allocated'){
          await validateAllocatedTransfer(tx,item,input);
          // Serialize approval/completion against all existing stock writers.
          const lock=await tx.inventoryItem.updateMany({where:{id:item.id,updatedAt:item.updatedAt,currentStock:item.currentStock},data:{updatedAt:new Date()}});
          if(lock.count!==1)return reject(409,'Inventory changed concurrently');
        }else{
        const target=await validateRelocation(tx,item,input);
        if(action==='complete'){
          const changed=await tx.inventoryItem.updateMany({where:{id:item.id,plantId:item.plantId,locationId:input.fromLocationId,currentStock:input.quantity,isActive:true},data:{locationId:target.id,location:target.name,binLocation:null,shelfLocation:null}});
          if(changed.count!==1)return reject(409,'Inventory changed; refresh before completing');
          // Relocation changes location, not total quantity. Do not fabricate stock movement pairs.
        }
        }
      }
      const claimed=await tx.inventoryTransfer.updateMany({where:{id,status:existing.status},data:{status,...(action==='approve'?{approvedById:session.userId,approvedAt:new Date()}:action==='complete'?{completedAt:new Date()}:{})}});
      if(claimed.count!==1)return reject(409,'Transfer changed concurrently');
      await tx.auditLog.create({data:{userId:session.userId,plantId:item.plantId,action:'update',entityType:'inventory_transfer',entityId:id,oldValues:JSON.stringify({status:existing.status,locationId:item.locationId,currentStock:item.currentStock}),newValues:JSON.stringify({status,fromLocationId:existing.fromLocationId,toLocationId:existing.toLocationId,quantity:existing.quantity,currentStock:item.currentStock,physicalReceiptConfirmed:action==='complete',mode:existing.allocationMode})}});
      return tx.inventoryTransfer.findUniqueOrThrow({where:{id},include:includeTransfer});
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data:result});
  }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
}
