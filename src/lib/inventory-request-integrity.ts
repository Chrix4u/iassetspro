import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { type SessionData } from '@/lib/auth';
import { canAccessPlantStrict, type PlantScopeResult } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { reject } from '@/lib/inventory-relocation';

export const requestInclude={items:{include:{item:{select:{id:true,name:true,itemCode:true,unitOfMeasure:true}}}},requestedBy:{select:{id:true,fullName:true}},approvedBy:{select:{id:true,fullName:true}}} as const;
export function requestScope(scope:PlantScopeResult):Prisma.InventoryRequestWhereInput {
  if(scope.denyAccess)return {id:'__ACCESS_DENIED__'};
  if(scope.isSystemWide)return {};
  const plantIds=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
  return {OR:plantIds.map(plantId=>({plantId,items:{every:{item:{is:{plantId}}}}}))};
}
export function canReadRequest(scope:PlantScopeResult,record:{plantId:string|null;items:{item:{plantId:string}}[]}){
  if(scope.denyAccess)return false;
  if(scope.isSystemWide)return true;
  return !!record.plantId&&canAccessPlantStrict(scope,record.plantId)&&record.items.every(line=>line.item.plantId===record.plantId);
}
export async function validateRequestWrite(scope:PlantScopeResult,session:SessionData,record:{plantId:string|null;items:{item:{plantId:string}}[]}){
  if(!record.plantId||!record.items.length||record.items.some(line=>line.item.plantId!==record.plantId))return reject(409,'Legacy or inconsistent request requires authorized reconciliation before changes');
  if(!(await canWriteInventoryPlant(scope,session,record.plantId)))return reject(403,'Plant write access required');
  return record.plantId;
}
export function parseRequest(body:unknown){
  if(!body||typeof body!=='object')return reject(400,'Request details required');
  const b=body as Record<string,unknown>;
  if(typeof b.title!=='string'||!b.title.trim()||b.title.length>500)return reject(400,'Title is required (maximum 500 characters)');
  const priority=b.priority??'medium';
  if(typeof priority!=='string'||!['low','medium','high','urgent'].includes(priority))return reject(400,'Invalid priority');
  if(!Array.isArray(b.items)||!b.items.length||b.items.length>100)return reject(400,'Select 1–100 distinct inventory items');
  const seen=new Set<string>();
  const items=b.items.map((raw:unknown)=>{
    if(!raw||typeof raw!=='object')return reject(400,'Invalid request item');
    const line=raw as Record<string,unknown>;
    if(typeof line.itemId!=='string'||!line.itemId.trim()||seen.has(line.itemId)||typeof line.quantity!=='number'||!Number.isFinite(line.quantity)||line.quantity<=0)return reject(400,'Each item must be unique with a positive finite quantity');
    seen.add(line.itemId);
    return {itemId:line.itemId,quantityRequested:line.quantity,notes:typeof line.notes==='string'?line.notes.trim().slice(0,2000)||null:null};
  });
  if(b.plantId!==undefined&&b.plantId!==null&&(typeof b.plantId!=='string'||!b.plantId.trim()))return reject(400,'Invalid plant');
  return {title:b.title.trim(),priority,description:typeof b.description==='string'?b.description.trim().slice(0,4000)||null:null,notes:typeof b.notes==='string'?b.notes.trim().slice(0,2000)||null:null,plantId:typeof b.plantId==='string'?b.plantId:null,items};
}
export async function decideRequest(id:string,action:'approve'|'reject',notes:string,scope:PlantScopeResult,session:SessionData){
  return db.$transaction(async tx=>{
    const existing=await tx.inventoryRequest.findUnique({where:{id},include:{items:{include:{item:true}}}});
    if(!existing)return reject(404,'Request not found');
    if(!canReadRequest(scope,existing))return reject(404,'Request not found');
    const plantId=await validateRequestWrite(scope,session,existing);
    if(existing.status!=='pending')return reject(409,'Only pending requests may be reviewed');
    if(action==='approve'&&existing.items.some(line=>!line.item.isActive||!Number.isFinite(line.quantityRequested)||line.quantityRequested<=0||line.quantityFulfilled!==0))return reject(409,'Invalid request lines require review before approval');
    const status=action==='approve'?'approved':'rejected';
    const claim=await tx.inventoryRequest.updateMany({where:{id,plantId,status:'pending',updatedAt:existing.updatedAt},data:{status,approvedById:session.userId,approvedAt:new Date(),notes:notes?[existing.notes,notes].filter(Boolean).join('\n'):existing.notes}});
    if(claim.count!==1)return reject(409,'Request changed concurrently');
    await tx.auditLog.create({data:{userId:session.userId,plantId,action:'update',entityType:'inventory_request',entityId:id,oldValues:JSON.stringify({status:'pending'}),newValues:JSON.stringify({status,notes:notes||null,stockReserved:false})}});
    return tx.inventoryRequest.findUniqueOrThrow({where:{id},include:requestInclude});
  },{isolationLevel:'Serializable'});
}
