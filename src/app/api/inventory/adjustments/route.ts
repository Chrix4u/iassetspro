import { locationAvailable } from '@/lib/inventory-location-movement';
import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession, hasAnyPermission, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { reject, relocationError } from '@/lib/inventory-relocation';
import { assertNoOpenReservations } from '@/lib/inventory-reservation-guards';
import { parseInventoryCount } from '@/lib/inventory-adjustment-count';

const include = {item:{select:{id:true,name:true,itemCode:true}},createdBy:{select:{id:true,fullName:true}},approvedBy:{select:{id:true,fullName:true}}} as const;
function failure(error:unknown) { const {status,message}=relocationError(error); return NextResponse.json({success:false,error:status===500?'Could not process inventory adjustment':message},{status}); }

export async function GET(request:NextRequest) {
  try {
    const session=getSession(request);
    if(!session)return rejectResponse(401,'Not authenticated');
    if(!isAdmin(session)&&!hasAnyPermission(session,['inventory_adjustments.view','inventory_adjustments.create','inventory_adjustments.update','inventory_adjustments.approve']))return rejectResponse(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return rejectResponse(403,'Access denied');
    const scoped:Prisma.InventoryAdjustmentWhereInput=scope.isSystemWide?{}:{item:{is:{plantId:scope.isScoped&&scope.plantId?scope.plantId:{in:scope.accessiblePlantIds}}}};
    const where:Prisma.InventoryAdjustmentWhereInput={...scoped};
    const search=request.nextUrl.searchParams.get('search'),status=request.nextUrl.searchParams.get('status'),type=request.nextUrl.searchParams.get('type');
    if(status&&status!=='all')where.status=status;
    if(type&&type!=='all')where.type=type;
    if(search)where.OR=[{adjustmentNumber:{contains:search}},{reason:{contains:search}},{item:{is:{name:{contains:search}}}}];
    const [data,total,pending,approved,rejected]=await Promise.all([
      db.inventoryAdjustment.findMany({where,include,orderBy:{createdAt:'desc'}}),
      db.inventoryAdjustment.count({where:scoped}),
      db.inventoryAdjustment.count({where:{...scoped,status:'pending'}}),
      db.inventoryAdjustment.count({where:{...scoped,status:'approved'}}),
      db.inventoryAdjustment.count({where:{...scoped,status:'rejected'}})
    ]);
    return NextResponse.json({success:true,data,kpis:{total,pending,approved,rejected}});
  }catch(error){return failure(error);}
}
function rejectResponse(status:number,error:string){return NextResponse.json({success:false,error},{status});}
export async function POST(request:NextRequest) {
  try {
    const session=getSession(request);
    if(!session)return rejectResponse(401,'Not authenticated');
    if(!isAdmin(session)&&!hasPermission(session,'inventory_adjustments.create'))return rejectResponse(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return rejectResponse(403,'Access denied');
    const body=await request.json().catch(()=>null),input=parseInventoryCount(body);
    const locationId=body?.locationId===undefined?null:body.locationId;
    if(locationId!==null&&(typeof locationId!=='string'||!locationId.trim()))return reject(400,'Invalid count location');
    const result=await db.$transaction(async tx=>{
      const item=await tx.inventoryItem.findUnique({where:{id:input.itemId}});
      if(!item)return reject(404,'Inventory item not found');
      if(!(await canWriteInventoryPlant(scope,session,item.plantId)))return reject(403,'Plant write access required');
      await assertNoOpenReservations(tx,item.id);
      if(locationId===null&&await tx.inventoryStockAllocation.count({where:{itemId:item.id}})>1)return reject(409,'Select a specific storage location for this count');
      const observed=locationId===null?item.currentStock:await locationAvailable(tx,item,locationId);
      if(!item.isActive||observed!==input.expectedStock)return reject(409,'Item inactive or location quantity changed; refresh and recount');
      const countLocation=locationId===null?null:await tx.inventoryLocation.findUniqueOrThrow({where:{id:locationId},select:{name:true}});
      const prefix='ADJ-'+new Date().toISOString().slice(0,7).replace('-','');
      const numbers=await tx.inventoryAdjustment.findMany({where:{adjustmentNumber:{startsWith:prefix+'-'}},select:{adjustmentNumber:true}});
      const last=numbers.reduce((max,row)=>{const n=Number(row.adjustmentNumber.slice(prefix.length+1));return Number.isSafeInteger(n)&&n>0?Math.max(max,n):max;},0);
      const adjustmentNumber=prefix+'-'+String(last+1).padStart(4,'0');
      const record=await tx.inventoryAdjustment.create({data:{...input,adjustmentNumber,allocationMode:locationId===null?'aggregate':'location',countLocationName:countLocation?.name??null,expectedLocationId:locationId??item.locationId,expectedItemUpdatedAt:item.updatedAt,createdById:session.userId},include});
      await tx.auditLog.create({data:{userId:session.userId,plantId:item.plantId,action:'create',entityType:'inventory_adjustment',entityId:record.id,newValues:JSON.stringify({adjustmentNumber,...input,locationId:locationId??item.locationId,allocationMode:locationId===null?'aggregate':'location',itemUpdatedAt:item.updatedAt})}});
      return record;
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data:result},{status:201});
  }catch(error){return failure(error);}
}
