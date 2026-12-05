import {NextRequest,NextResponse} from 'next/server';
import {db} from '@/lib/db';
import {isAdmin,type SessionData} from '@/lib/auth';
import {getPlantScope,canAccessPlantStrict,type PlantScopeResult} from '@/lib/plant-scope';
export class DocumentAccessError extends Error {
  constructor(public status:number,message:string){super(message);}
}
export function documentAccessFailure(error:unknown){
  return error instanceof DocumentAccessError?NextResponse.json({success:false,error:error.message},{status:error.status}):null;
}
export async function documentScope(request:NextRequest,session:SessionData){
  const scope=await getPlantScope(request,session);
  if(scope.denyAccess)throw new DocumentAccessError(403,'Plant scope not authorized');
  return scope;
}
export function documentPlantFilter(scope:PlantScopeResult,requested:unknown):{plantId?:string;plantIds?:string[]}{
  if(requested!==undefined&&requested!==null&&requested!==''){
    if(typeof requested!=='string'||!canAccessPlantStrict(scope,requested))throw new DocumentAccessError(403,'Plant scope not authorized');
    return {plantId:requested};
  }
  if(scope.isSystemWide)return {};
  if(scope.isScoped&&scope.plantId)return {plantId:scope.plantId};
  return {plantIds:scope.accessiblePlantIds};
}
export async function assertDocumentPlant(scope:PlantScopeResult,session:SessionData,plantId:string|null,write=false){
  if(!canAccessPlantStrict(scope,plantId))throw new DocumentAccessError(403,'Plant scope not authorized');
  if(!write||isAdmin(session)||session.roles.includes('plant_manager'))return;
  const grant=plantId?await db.userPlant.findFirst({where:{userId:session.userId,plantId,accessLevel:{in:['write','admin']}},select:{plantId:true}}):null;
  if(!grant)throw new DocumentAccessError(403,'Plant write access required');
}
export async function requireDocument(scope:PlantScopeResult,session:SessionData,id:string,write=false){
  if(typeof id!=='string'||!id.trim())throw new DocumentAccessError(400,'Document ID required');
  const doc=await db.engineeringDocument.findUnique({where:{id},select:{id:true,plantId:true,status:true}});
  if(!doc)throw new DocumentAccessError(404,'Document not found');
  await assertDocumentPlant(scope,session,doc.plantId,write);
  return doc;
}
