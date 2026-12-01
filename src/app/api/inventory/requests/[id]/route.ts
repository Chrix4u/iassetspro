import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasAnyPermission, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { reject, relocationError } from '@/lib/inventory-relocation';
import { canReadRequest, validateRequestWrite, requestInclude } from '@/lib/inventory-request-integrity';
import type { Prisma } from '@prisma/client';
function fail(status:number,error:string){return NextResponse.json({success:false,error},{status});}
function failure(error:unknown){const {status,message}=relocationError(error);return fail(status,status===500?'Could not process inventory request':message);}
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    const session=getSession(request);if(!session)return fail(401,'Not authenticated');
    if(!isAdmin(session)&&!hasAnyPermission(session,['material_requisitions.view','material_requisitions.create','material_requisitions.update','material_requisitions.approve','material_requisitions.reject','material_requisitions.issue','inventory.reserve']))return fail(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return fail(403,'Access denied');
    const {id}=await params;
    const record=await db.inventoryRequest.findUnique({where:{id},include:{...requestInclude,items:{include:{item:{select:{id:true,name:true,itemCode:true,plantId:true}}}}}});
    if(!record||!canReadRequest(scope,record))return fail(404,'Request not found');
    return NextResponse.json({success:true,data:record});
  }catch(error){return failure(error);}
}
export async function PUT(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    const session=getSession(request);if(!session)return fail(401,'Not authenticated');
    if(!hasPermission(session, 'material_requisitions.update')&&!isAdmin(session))return fail(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return fail(403,'Access denied');
    const {id}=await params,body=await request.json().catch(()=>null);
    if(!body||typeof body!=='object'||Array.isArray(body))return fail(400,'Request details required');
    if(body.status!==undefined)return fail(400,'Request status must be changed through the approval or rejection workflow');
    const updateData:Prisma.InventoryRequestUpdateManyMutationInput={};
    for(const field of ['title','description','priority','notes'] as const){
      if(body[field]===undefined)continue;
      if(field==='title'){if(typeof body.title!=='string'||!body.title.trim()||body.title.length>500)return fail(400,'Invalid title');updateData.title=body.title.trim();}
      else if(field==='priority'){if(!['low','medium','high','urgent'].includes(body.priority))return fail(400,'Invalid priority');updateData.priority=body.priority;}
      else {if(body[field]!==null&&typeof body[field]!=='string')return fail(400,'Invalid request text');updateData[field]=typeof body[field]==='string'?body[field].trim().slice(0,4000)||null:null;}
    }
    if(!Object.keys(updateData).length)return fail(400,'No editable changes');
    const data=await db.$transaction(async tx=>{
      const existing=await tx.inventoryRequest.findUnique({where:{id},include:{items:{include:{item:true}}}});
      if(!existing||!canReadRequest(scope,existing))return reject(404,'Request not found');
      const plantId=await validateRequestWrite(scope,session,existing);
      if(existing.status!=='pending')return reject(409,'Only pending requests can be edited');
      const changed=await tx.inventoryRequest.updateMany({where:{id,plantId,status:'pending',updatedAt:existing.updatedAt},data:updateData});
      if(changed.count!==1)return reject(409,'Request changed concurrently');
      await tx.auditLog.create({data:{userId:session.userId,plantId,action:'update',entityType:'inventory_request',entityId:id,oldValues:JSON.stringify({title:existing.title,description:existing.description,priority:existing.priority,notes:existing.notes}),newValues:JSON.stringify(updateData)}});
      return tx.inventoryRequest.findUniqueOrThrow({where:{id},include:requestInclude});
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data});
  }catch(error){return failure(error);}
}
