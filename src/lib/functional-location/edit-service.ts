import {Prisma} from '@prisma/client';
import {db} from '@/lib/db';
import {canAccessPlantStrict,type PlantScopeResult} from '@/lib/plant-scope';
import {LocationEditError,parseHierarchyEdit,parseLocationEdit,resolveEditedLocationCode} from './edit-policy';
const stale=()=>new LocationEditError('Record changed. Reload before saving.',409);
export async function editHierarchy(id:string,raw:unknown,actorId:string){
 const input=parseHierarchyEdit(raw);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('functional-location-configuration'))`;
  const current=await tx.hierarchySystem.findUnique({where:{id},include:{levels:true,_count:{select:{functionalLocations:true,assetAssignments:true}}}});
  if(!current)throw new LocationEditError('Hierarchy not found',404);
  if(current.updatedAt.toISOString()!==input.updatedAt)throw stale();
  const existing=new Map(current.levels.map(l=>[l.id,l]));
  if(input.levels.some(l=>l.id!==null&&!existing.has(l.id))||current.levels.some(l=>!input.levels.some(next=>next.id===l.id)))throw new LocationEditError('Existing level identities must be preserved. Mark unused levels inactive instead of removing them.',409);
  const levels=input.levels.map((l,i)=>{
   const old=l.id===null?undefined:existing.get(l.id);
   return {id:l.id,label:l.label,description:l.description,order:l.order??old?.order??i+1,isRequired:l.isRequired??old?.isRequired??true,allowAssetAssignment:l.allowAssetAssignment??old?.allowAssetAssignment??false,codePrefix:l.codePrefix!==undefined?l.codePrefix:old?.codePrefix??null,isActive:l.isActive??old?.isActive??true};
  });
  if(new Set(levels.map(l=>l.order)).size!==levels.length||!levels.some(l=>l.isActive))throw new LocationEditError('Level order must be unique and at least one level active.');
  const config={code:current.code,purpose:current.purpose,codeMode:current.codeMode,codeSeparator:current.codeSeparator,allowCodeOverride:current.allowCodeOverride,isPrimary:current.isPrimary,isActive:current.isActive,...input.config};
  if(config.isPrimary&&!config.isActive)throw new LocationEditError('A primary hierarchy must remain active.');
  if(current.isPrimary&&!config.isPrimary)throw new LocationEditError('Select another active hierarchy as primary first.',409);
  const protectedKeys=['code','purpose','codeMode','codeSeparator','allowCodeOverride','isActive'] as const;
  const structural=protectedKeys.some(k=>config[k]!==current[k])||levels.some(l=>{const old=l.id===null?undefined:existing.get(l.id);return !old||l.order!==old.order||l.isRequired!==old.isRequired||l.allowAssetAssignment!==old.allowAssetAssignment||l.codePrefix!==old.codePrefix||l.isActive!==old.isActive;});
  if(structural&&(current._count.functionalLocations||current._count.assetAssignments))throw new LocationEditError('Structural settings are protected while locations or assignment history exist. Names, descriptions and primary selection remain editable.',409);
  if(config.isPrimary&&!current.isPrimary){
   const previous=await tx.hierarchySystem.findMany({where:{isPrimary:true,id:{not:id}},select:{id:true}});
   await tx.hierarchySystem.updateMany({where:{isPrimary:true,id:{not:id}},data:{isPrimary:false}});
   for(const row of previous)await tx.auditLog.create({data:{userId:actorId,action:'update',entityType:'hierarchy_system',entityId:row.id,oldValues:JSON.stringify({isPrimary:true}),newValues:JSON.stringify({isPrimary:false})}});
  }
  const updated=await tx.hierarchySystem.update({where:{id,updatedAt:current.updatedAt},data:{name:input.name,description:input.description,...config}});
  if(structural){
   // Move existing orders outside the final range first: the unique constraint is immediate.
   const offset=Math.max(100,...current.levels.map(l=>l.order),...levels.map(l=>l.order));
   if(offset>1000000)throw new LocationEditError('Level order requires review',409);
   for(const [i,l] of current.levels.entries())await tx.hierarchyLevel.update({where:{id:l.id,hierarchySystemId:id},data:{order:offset+i+1}});
  }
  const appliedLevels: Array<Omit<(typeof levels)[number], "id"> & {id:string}>=[];
  for(const {id:levelId,...data} of levels){
   const saved=levelId===null?await tx.hierarchyLevel.create({data:{...data,hierarchySystemId:id}}):await tx.hierarchyLevel.update({where:{id:levelId,hierarchySystemId:id},data});
   appliedLevels.push({id:saved.id,...data});
  }
  const snapshot=(l:typeof current.levels[number])=>({id:l.id,label:l.label,description:l.description,order:l.order,isRequired:l.isRequired,allowAssetAssignment:l.allowAssetAssignment,codePrefix:l.codePrefix,isActive:l.isActive});
  await tx.auditLog.create({data:{userId:actorId,action:'update',entityType:'hierarchy_system',entityId:id,oldValues:JSON.stringify({name:current.name,description:current.description,code:current.code,purpose:current.purpose,codeMode:current.codeMode,codeSeparator:current.codeSeparator,allowCodeOverride:current.allowCodeOverride,isPrimary:current.isPrimary,isActive:current.isActive,levels:current.levels.map(snapshot)}),newValues:JSON.stringify({name:input.name,description:input.description,...config,levels:appliedLevels})}});
  return updated;
 },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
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
  if(error.code==='P2002')return {status:409,message:'The system or Location Code already exists, or the level order conflicts.'};
  if(error.code==='P2034'||error.code==='P2025')return {status:409,message:'Record changed. Reload before saving.'};
 }
 return {status:400,message:'Could not save edit. Check the values and reload.'};
}
