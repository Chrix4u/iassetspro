import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { canReadInventoryLocations, inventoryLocationWhere, validateLocationOwner, parseLocationFields } from '@/lib/inventory-location-ownership';
import { reject, relocationError } from '@/lib/inventory-relocation';

const includeLocation={plant:{select:{id:true,name:true,code:true}},createdBy:{select:{id:true,fullName:true}},_count:{select:{items:true}}} as const;
const failure=(error:unknown)=>{const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not process inventory location':message},{status});};
export async function GET(request:NextRequest){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!canReadInventoryLocations(session))return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
    const scoped=inventoryLocationWhere(scope),search=request.nextUrl.searchParams.get('search'),type=request.nextUrl.searchParams.get('type'),status=request.nextUrl.searchParams.get('status');
    const filter:Prisma.InventoryLocationWhereInput={};
    if(type)filter.type=type;
    if(status==='active'||status==='inactive')filter.isActive=status==='active';
    if(search)filter.OR=[{name:{contains:search}},{code:{contains:search}},{address:{contains:search}}];
    const authorizedIds=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
    const include=scope.isSystemWide?includeLocation:{...includeLocation,_count:{select:{items:{where:{plantId:{in:authorizedIds}}}}}};
    const [data,total,active,unassigned]=await Promise.all([
      db.inventoryLocation.findMany({where:{AND:[scoped,filter]},include,orderBy:{createdAt:'desc'}}),
      db.inventoryLocation.count({where:scoped}),
      db.inventoryLocation.count({where:{AND:[scoped,{isActive:true}]}}),
      db.inventoryLocation.count({where:{AND:[scoped,{plantId:null}]}}),
    ]);
    const allocationCounts=data.length?await db.inventoryStockAllocation.groupBy({by:['locationId'],where:{locationId:{in:data.map(l=>l.id)},...(scope.isSystemWide?{}:{plantId:{in:authorizedIds}})},_count:{_all:true}}):[];
    const counts=new Map(allocationCounts.map(a=>[a.locationId,a._count._all]));
    return NextResponse.json({success:true,data:data.map(l=>({...l,allocationCount:counts.get(l.id)||0})),kpis:{total,active,inactive:total-active,unassigned}});
  }catch(error){return failure(error);}
}
export async function POST(request:NextRequest){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!isAdmin(session)&&!hasPermission(session,'inventory_locations.create'))return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
    const scope=await getPlantScope(request,session),body=await request.json().catch(()=>null);
    if(!body||typeof body!=='object'||typeof body.plantId!=='string'||!body.plantId.trim())return reject(400,'Plant is required');
    const plantId=body.plantId;
    if(!(await canWriteInventoryPlant(scope,session,plantId)))return reject(403,'Plant write access required');
    const fields=parseLocationFields(body,true);
    const location=await db.$transaction(async tx=>{
      await validateLocationOwner(tx,plantId);
      const result=await tx.inventoryLocation.create({data:{name:fields.name as string,code:fields.code as string,type:fields.type as string,address:typeof fields.address==='string'?fields.address:null,plantId,createdById:session.userId},include:includeLocation});
      await tx.auditLog.create({data:{userId:session.userId,plantId,action:'create',entityType:'inventory_location',entityId:result.id,newValues:JSON.stringify({code:result.code,name:result.name,plantId})}});
      return result;
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data:location},{status:201});
  }catch(error){return failure(error);}
}
