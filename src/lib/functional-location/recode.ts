import {createHash,randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {buildLocationCode,normalizeLocationCode,type LocationCodeMode} from './location-code';
import {LocationEditError} from './edit-policy';
export type RecodeNode={id:string;parentId:string|null;hierarchyLevelId:string;plantId:string|null;locationCode:string;codeSegment:string|null;updatedAt:Date};
type Rules={codeMode:string;codeSeparator:string;allowCodeOverride:boolean};
type Change={id:string;plantId:string|null;oldCode:string;newCode:string;oldSegment:string|null;newSegment:string|null};
export type CodeReview={preview:boolean;digest?:string};
export type CodePreview={digest:string;changes:{label:string;oldCode:string;newCode:string}[];affectedLocations:number};
export function readCodeReview(raw:unknown):{input:unknown;review?:CodeReview}{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {input:raw};
 const {codeReview,...input}=raw as Record<string,unknown>;
 if(codeReview===undefined)return {input};
 if(codeReview==='preview')return {input,review:{preview:true}};
 if(typeof codeReview==='string'&&/^[a-f0-9]{64}$/.test(codeReview))return {input,review:{preview:false,digest:codeReview}};
 throw new LocationEditError('Invalid code review');
}
/** Infer existing generated codes only from exact old rules; preserve mixed-mode overrides. */
export function planRecoding(nodes:RecodeNode[],oldRules:Rules,newRules:Rules,oldPrefixes:Map<string,string|null>,newPrefixes:Map<string,string|null>,target?:{id:string;code:string;segment:string|null}):Change[]{
 if(nodes.length>2000)throw new LocationEditError('This hierarchy exceeds the interactive recoding limit. Contact your administrator.',409);
 const byId=new Map(nodes.map(n=>[n.id,n])),done=new Map<string,string>(),visiting=new Set<string>(),changes:Change[]=[];
 if(target&&!byId.has(target.id))throw new LocationEditError('Location changed. Reload and try again.',409);
 const visit=(n:RecodeNode):string=>{
  if(done.has(n.id))return done.get(n.id)!;
  if(visiting.has(n.id))throw new LocationEditError('Invalid location tree',409);
  visiting.add(n.id);
  const parent=n.parentId?byId.get(n.parentId):undefined;
  if(n.parentId&&!parent)throw new LocationEditError('Invalid parent reference',409);
  const parentCode=parent?visit(parent):null;
  if(!oldPrefixes.has(n.hierarchyLevelId)||!newPrefixes.has(n.hierarchyLevelId))throw new LocationEditError('Invalid hierarchy level',409);
  let next=n.locationCode,segment=n.codeSegment;
  if(target?.id===n.id){next=target.code;segment=target.segment;}
  else if(oldRules.codeMode!=='manual'){
   const oldPrefix=oldPrefixes.get(n.hierarchyLevelId),newPrefix=newPrefixes.get(n.hierarchyLevelId);
   const affected=parentCode!==(parent?.locationCode??null)||oldPrefix!==newPrefix||oldRules.codeSeparator!==newRules.codeSeparator;
   if(affected){
    let expected:string|undefined;
    if(n.codeSegment)expected=buildLocationCode({mode:'generated',separator:oldRules.codeSeparator,parentCode:parent?.locationCode,prefix:oldPrefix,segment:n.codeSegment,allowOverride:false});
    if(expected===n.locationCode)next=buildLocationCode({mode:'generated',separator:newRules.codeSeparator,parentCode,prefix:newPrefix,segment:n.codeSegment,allowOverride:false});
    else if(oldRules.codeMode==='generated'||!oldRules.allowCodeOverride)throw new LocationEditError('An affected generated code does not match its existing rules. Review the legacy record first.',409);
   }
  }
  if(next.length>256)throw new LocationEditError('A resulting Location Code exceeds 256 characters',409);
  if(next!==n.locationCode||segment!==n.codeSegment)changes.push({id:n.id,plantId:n.plantId,oldCode:n.locationCode,newCode:next,oldSegment:n.codeSegment,newSegment:segment});
  visiting.delete(n.id);done.set(n.id,next);return next;
 };
 for(const n of nodes)visit(n);
 const seen=new Set<string>();
 for(const next of done.values()){const key=normalizeLocationCode(next);if(seen.has(key))throw new LocationEditError('The proposed codes conflict with existing location codes.',409);seen.add(key);}
 return changes.sort((a,b)=>a.id.localeCompare(b.id));
}
export function reviewPlan(actor:string,kind:string,id:string,input:unknown,baseline:unknown,changes:Change[],extra:CodePreview['changes']=[]):CodePreview{
 const digest=createHash('sha256').update(JSON.stringify({actor,kind,id,input,baseline,changes,extra})).digest('hex');
 return {digest,affectedLocations:changes.length,changes:[...extra,...changes.map(c=>({label:c.oldCode===c.newCode?'Location segment':'Location',oldCode:c.oldCode===c.newCode?(c.oldSegment??'(none)'):c.oldCode,newCode:c.oldCode===c.newCode?(c.newSegment??'(none)'):c.newCode}))]};
}
export function confirmReview(review:CodeReview,preview:CodePreview){
 if(!review.preview&&review.digest!==preview.digest)throw new LocationEditError('The reviewed plan has changed. Preview again before saving.',409);
}
/** All affected IDs remain stable; temporary values allow safe unique-code swaps. */
export async function applyRecoding(tx:Prisma.TransactionClient,changes:Change[],actorId:string){
 for(const c of changes)if(c.oldCode!==c.newCode)await tx.functionalLocation.update({where:{id:c.id},data:{locationCode:'RECODE-TEMP-'+randomUUID().toUpperCase()}});
 for(const c of changes){
  await tx.functionalLocation.update({where:{id:c.id},data:{locationCode:c.newCode,codeSegment:c.newSegment}});
  await tx.auditLog.create({data:{userId:actorId,action:'update',entityType:'functional_location',entityId:c.id,plantId:c.plantId,oldValues:JSON.stringify({locationCode:c.oldCode,codeSegment:c.oldSegment}),newValues:JSON.stringify({locationCode:c.newCode,codeSegment:c.newSegment,reason:'reviewed_recoding'})}});
 }
}
export async function loadRecodeNodes(tx:Prisma.TransactionClient,systemId:string){
 const nodes=await tx.functionalLocation.findMany({where:{hierarchySystemId:systemId},select:{id:true,parentId:true,hierarchyLevelId:true,plantId:true,locationCode:true,codeSegment:true,updatedAt:true},orderBy:{id:'asc'},take:2001});
 if(nodes.length>2000)throw new LocationEditError('This hierarchy exceeds the interactive recoding limit. Contact your administrator.',409);
 return nodes;
}
