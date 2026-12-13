import {Prisma} from '@prisma/client';
import {db} from '@/lib/db';
import {canAccessPlantStrict,type PlantScopeResult} from '@/lib/plant-scope';
import {LocationEditError,parseHierarchyEdit,parseLocationEdit,resolveEditedLocationCode} from './edit-policy';
const stale=()=>new LocationEditError('Record changed. Reload before saving.',409);
export async function editHierarchy(id:string,raw:unknown,actorId:string){
 const input=parseHierarchyEdit(raw);
 return db.$transaction(async tx=>{
  const current=await tx.hierarchySystem.findUnique({where:{id},include:{levels:true}});
  if(!current)throw new LocationEditError('Hierarchy not found',404);
  if(current.updatedAt.toISOString()!==input.updatedAt)throw stale();
  if(current.levels.length!==input.levels.length||input.levels.some(l=>!current.levels.some(old=>old.id===l.id)))throw new LocationEditError('Existing level identities must be preserved',409);
  const updated=await tx.hierarchySystem.update({where:{id,updatedAt:current.updatedAt},data:{name:input.name,description:input.description}});
  for(const l of input.levels)await tx.hierarchyLevel.update({where:{id:l.id,hierarchySystemId:id},data:{label:l.label,description:l.description}});
  await tx.auditLog.create({data:{userId:actorId,action:'update',entityType:'hierarchy_system',entityId:id,oldValues:JSON.stringify({name:current.name,description:current.description,levels:current.levels.map(({id,label,description})=>({id,label,description}))}),newValues:JSON.stringify({name:input.name,description:input.description,levels:input.levels})}});
  return updated;
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}
export async function editLocation(id:string,raw:unknown,actorId:string,scope:PlantScopeResult,privileged:boolean){
 const input=parseLocationEdit(raw);
 return db.$transaction(async tx=>{
  const current=await tx.functionalLocation.findUnique({where:{id},include:{hierarchySystem:true,hierarchyLevel:true,parent:{select:{locationCode:true}},_count:{select:{children:true,assetAssignments:true}}}});
  if(!current)throw new LocationEditError('Functional location not found',404);
  if(!canAccessPlantStrict(scope,current.plantId))throw new LocationEditError('Plant access denied. Global locations require system-wide access.',403);
  if(!privileged&&!scope.isSystemWide){
   const grant=await tx.userPlant.findFirst({where:{userId:actorId,plantId:current.plantId!,accessLevel:{in:['write','admin']}}});
   if(!grant)throw new LocationEditError('Plant write access required',403);
  }
  if(current.updatedAt.toISOString()!==input.updatedAt)throw stale();
  const recode=input.locationCode!==undefined||input.codeSegment!==undefined;
  const historical=recode&&(
   await tx.maintenanceRequest.count({where:{functionalLocationIdSnapshot:id}})>0||
   await tx.workOrder.count({where:{functionalLocationIdSnapshot:id}})>0
  );
  const code=resolveEditedLocationCode(input,current,current.hierarchySystem,current.parent?.locationCode??null,current.hierarchyLevel.codePrefix,!!(current._count.children||current._count.assetAssignments||historical));
  const next={name:input.name,description:input.description,...code};
  const updated=await tx.functionalLocation.update({where:{id,updatedAt:current.updatedAt},data:next});
  await tx.auditLog.create({data:{userId:actorId,action:'update',entityType:'functional_location',entityId:id,plantId:current.plantId,oldValues:JSON.stringify({name:current.name,description:current.description,locationCode:current.locationCode,codeSegment:current.codeSegment}),newValues:JSON.stringify(next)}});
  return updated;
 },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
}
export function editError(error:unknown){
 if(error instanceof LocationEditError)return {status:error.status,message:error.message};
 if(error instanceof Prisma.PrismaClientKnownRequestError){
  if(error.code==='P2002')return {status:409,message:'Location Code already exists in this hierarchy'};
  if(error.code==='P2034'||error.code==='P2025')return {status:409,message:'Record changed. Reload before saving.'};
 }
 return {status:400,message:'Could not save edit. Check the values and reload.'};
}
