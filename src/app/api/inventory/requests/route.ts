import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, hasAnyPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { reject, relocationError } from '@/lib/inventory-relocation';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { requestInclude, requestScope, parseRequest } from '@/lib/inventory-request-integrity';
import type { Prisma } from '@prisma/client';
function fail(status:number,error:string){return NextResponse.json({success:false,error},{status});}
function failure(error:unknown){const {status,message}=relocationError(error);return fail(status,status===500?'Could not process inventory request':message);}
export async function GET(request:NextRequest){
  try{
    const session=getSession(request);
    if(!session)return fail(401,'Not authenticated');
    if(!isAdmin(session)&&!hasAnyPermission(session,['material_requisitions.view','material_requisitions.create','material_requisitions.update','material_requisitions.approve','material_requisitions.reject','material_requisitions.issue','inventory.reserve']))return fail(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return fail(403,'Access denied');
    const scoped=requestScope(scope);
    const {searchParams}=request.nextUrl,search=searchParams.get('search'),status=searchParams.get('status'),priority=searchParams.get('priority');
    const filters:Prisma.InventoryRequestWhereInput={};
    if(status&&status!=='all')filters.status=status;
    if(priority&&priority!=='all')filters.priority=priority;
    if(search)filters.OR=[{requestNumber:{contains:search}},{title:{contains:search}}];
    const [data,total,pending,approved,fulfilled]=await Promise.all([
      db.inventoryRequest.findMany({where:{AND:[scoped,filters]},include:requestInclude,orderBy:{createdAt:'desc'}}),
      db.inventoryRequest.count({where:scoped}),db.inventoryRequest.count({where:{AND:[scoped,{status:'pending'}]}}),db.inventoryRequest.count({where:{AND:[scoped,{status:'approved'}]}}),db.inventoryRequest.count({where:{AND:[scoped,{status:{in:['partially_fulfilled','fulfilled']}}]}})
    ]);
    return NextResponse.json({success:true,data,kpis:{total,pending,approved,fulfilled}});
  }catch(error){return failure(error);}
}
export async function POST(request:NextRequest){
  try{
    const session=getSession(request);
    if(!session)return fail(401,'Not authenticated');
    if(!hasPermission(session, 'material_requisitions.create')&&!isAdmin(session))return fail(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return fail(403,'Access denied');
    const input=parseRequest(await request.json().catch(()=>null));
    const data=await db.$transaction(async tx=>{
      const items=await tx.inventoryItem.findMany({where:{id:{in:input.items.map(line=>line.itemId)}},select:{id:true,plantId:true,isActive:true,unitCost:true}});
      if(items.length!==input.items.length||items.some(item=>!item.isActive))return reject(400,'Select active registered inventory items');
      const plantId=items[0].plantId;
      if(items.some(item=>item.plantId!==plantId)||input.plantId&&input.plantId!==plantId)return reject(409,'All items must belong to the same request plant');
      if(!(await canWriteInventoryPlant(scope,session,plantId)))return reject(403,'Plant write access required');
      const prefix='IR-'+new Date().toISOString().slice(0,7).replace('-','');
      const numbers=await tx.inventoryRequest.findMany({where:{requestNumber:{startsWith:prefix+'-'}},select:{requestNumber:true}});
      const last=numbers.reduce((max,row)=>{const n=Number(row.requestNumber.slice(prefix.length+1));return Number.isSafeInteger(n)&&n>0?Math.max(max,n):max;},0);
      const requestNumber=prefix+'-'+String(last+1).padStart(4,'0');
      const result=await tx.inventoryRequest.create({data:{requestNumber,title:input.title,description:input.description,priority:input.priority,notes:input.notes,plantId,requestedById:session.userId,items:{create:input.items.map(line=>({...line,unitCost:items.find(item=>item.id===line.itemId)?.unitCost??null}))}},include:requestInclude});
      await tx.auditLog.create({data:{userId:session.userId,plantId,action:'create',entityType:'inventory_request',entityId:result.id,newValues:JSON.stringify({requestNumber,title:input.title,items:input.items,stockReserved:false})}});
      return result;
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data},{status:201});
  }catch(error){return failure(error);}
}
