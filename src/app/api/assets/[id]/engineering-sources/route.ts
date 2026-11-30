import {resolveProviderKey} from '@/lib/ai/industrial-credentials';
import {createHash,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {researchPublicMachineName} from '@/lib/assets/name-first-research-service';
import {open,writeFile,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {NextRequest,NextResponse} from 'next/server';
import type {Prisma} from '@prisma/client';
import {db} from '@/lib/db';
import {getSession,hasPermission,isAdmin} from '@/lib/auth';
import {getPlantScope,canAccessPlantStrict} from '@/lib/plant-scope';
import {readBoundedJsonObject,BoundedJsonError} from '@/lib/smart-anatomy/bounded-json';
import {readBoundedMultipart,MultipartUploadError} from '@/lib/smart-anatomy/limited-multipart';
import {privateCadStorageRoot,assertPrivateCadStorageReady} from '@/lib/smart-anatomy/private-cad-storage';
import {inspectSelfContainedGlb} from '@/lib/smart-anatomy/validate-glb';
import {engineeringSearchQuery,normalizeSourceResults,safeSourceUrl,validateSourceFilename,validateSourceBytes,
 validateAcquisitionNotes,isImageSource,MAX_SOURCE_BYTES,type AcquiredSource,type EngineeringSources,type SourceCandidate,type SourceExtension,type ReferenceMarker} from '@/lib/assets/engineering-source-discovery';
import {getSpecialistConfig,runSpecialist,reserveSpecialist} from '@/lib/ai/industrial-client';
import {downloadPublicEngineeringSource} from '@/lib/assets/public-engineering-download';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const entity='machine_original_source';
const headers={'Cache-Control':'private, no-store'};
const ok=(data:unknown,status=200)=>NextResponse.json({success:true,data},{status,headers});
const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status,headers});
class SourceError extends Error{constructor(message:string,public status:number){super(message);}}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const parse=(value:string|null):Record<string,unknown>=>{try{const v=JSON.parse(value||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}};
const select={id:true,plantId:true,manufacturer:true,model:true,serialNumber:true,isActive:true,specification:true} as const;
type Asset=Prisma.AssetGetPayload<{select:typeof select}>;
type Context={params:Promise<{id:string}>};
async function authorize(req:NextRequest,ctx:Context,write:boolean){
 const session=getSession(req);
 if(!session)throw new SourceError('Not authenticated',401);
 if(!isAdmin(session)&&!hasPermission(session,'digital_twin.manage'))throw new SourceError('Engineering management permission required',403);
 const scope=await getPlantScope(req,session);
 const {id}=await ctx.params;
 if(!id||id.length>128)throw new SourceError('Invalid machine',400);
 const asset=await db.asset.findUnique({where:{id},select});
 if(!asset?.isActive||!asset.plantId||!canAccessPlantStrict(scope,asset.plantId))throw new SourceError('Machine not found in authorized plant',404);
 if(write&&!isAdmin(session)&&!scope.isSystemWide){
  const membership=await db.userPlant.findFirst({where:{userId:session.userId,plantId:asset.plantId},select:{accessLevel:true}});
  if(!membership||!['write','admin'].includes(membership.accessLevel))throw new SourceError('Plant write access required',403);
 }
 return {asset,session};
}
async function listFiles(asset:Asset){
 const logs=await db.auditLog.findMany({where:{entityType:entity,entityId:asset.id,plantId:asset.plantId,action:'acquire'},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{newValues:true},take:101});
 return logs.slice(0,100).flatMap(row=>{
  const value=parse(row.newValues);
  if(typeof value.id!=='string'||!uuid.test(value.id))return [];
  try{const name=validateSourceFilename(value.filename);if(value.format!==name.format)return [];}catch{return [];}
  if(typeof value.sha256!=='string'||!/^[0-9a-f]{64}$/.test(value.sha256)||typeof value.size!=='number'||value.size>MAX_SOURCE_BYTES||value.size<20)return [];
  return [value as unknown as AcquiredSource];
 });
}
async function localDocuments(asset:Asset,canView:boolean){
 if(!canView)return [];
 const terms=[asset.manufacturer?.trim(),asset.model?.trim()].filter((x):x is string=>!!x);
 const where:Prisma.EngineeringDocumentWhereInput={plantId:asset.plantId,status:{in:['approved','issued','under_review','draft']},
   OR:[{linkedAssetIds:{array_contains:[asset.id]}},...(terms.length===2?[{AND:terms.map(term=>({OR:[{title:{contains:term,mode:'insensitive' as const}},{description:{contains:term,mode:'insensitive' as const}},{documentNumber:{contains:term,mode:'insensitive' as const}}]}))}]:[])]};
 const rows=await db.engineeringDocument.findMany({where,take:20,orderBy:{updatedAt:'desc'},select:{id:true,title:true,documentNumber:true,revision:true,status:true,category:true,fileUrl:true}});
 return rows.map(({fileUrl,...row})=>({...row,hasFile:!!fileUrl}));
}
async function readSearchResponse(response:Response){
 const reader=response.body?.getReader();if(!reader)throw Error('Empty search response');
 let count=0;const chunks:Uint8Array[]=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;count+=value.length;if(count>1024*1024){await reader.cancel();throw Error('Search response too large');}chunks.push(value);}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}
async function retainedCandidates(asset:Asset):Promise<SourceCandidate[]>{
 const value=parse(asset.specification).aiDraft;
 if(!value||typeof value!=='object'||!('previewId' in value)||typeof value.previewId!=='string'||!uuid.test(value.previewId))return [];
 const [imported,preview]=await Promise.all([
  db.auditLog.findFirst({where:{entityType:'ai_asset_preview',entityId:value.previewId,plantId:asset.plantId,action:'import'},select:{newValues:true}}),
  db.auditLog.findFirst({where:{entityType:'ai_asset_preview',entityId:value.previewId,plantId:asset.plantId,action:'preview'},select:{newValues:true}}),
 ]);
 if(parse(imported?.newValues||null).assetId!==asset.id)return [];
 const research=parse(preview?.newValues||null).research;
 if(!research||typeof research!=='object'||!('candidates' in research)||!Array.isArray(research.candidates))return [];
 return normalizeSourceResults({search_result:research.candidates.map(x=>({title:x.title,link:x.url,content:x.snippet,publish_date:x.published}))},null,null);
}
async function searchSources(asset:Asset,userId:string,consent:boolean,canView:boolean,publicName?:string):Promise<EngineeringSources>{
 const [files,documents,specialists,retained]=await Promise.all([
  listFiles(asset),localDocuments(asset,canView),
  getSpecialistConfig(),retainedCandidates(asset),
 ]);
 const research=specialists.profiles.research;
 const selected=research.provider==='gemini'?'gemini':research.provider==='zai-api'||research.provider==='legacy'&&specialists.legacy?.provider==='zai-api'?'zai-api':null;
 const key=selected?resolveProviderKey(selected,specialists.legacy):'';
 const available=!!key;
 const result:EngineeringSources={provider:available?(selected==='gemini'?'gemini':'zai'):'unconfigured',searchStatus:'not-requested',candidates:retained,draftCandidates:retained,documents,files,
  note:'Local sources remain available. Web candidates are not verified licences, actual machine geometry or engineering approvals.'};
 if(!consent){if(retained.length)result.note='Retained public candidates from the reviewed AI proposal. These are model references, not certified installed-machine evidence.';return result;}
 if(publicName){const live=await researchPublicMachineName(publicName,{userId,plantId:asset.plantId!});const found=live.research;return {...result,candidates:found.candidates.length?found.candidates:retained,searchStatus:found.status==='no-results'||found.status==='not-requested'?'complete':found.status,note:found.note,...(live.groundedAnswer?{groundedAnswer:live.groundedAnswer}:{})};}
 const query=engineeringSearchQuery(asset.manufacturer,asset.model);
 if(!query){result.searchStatus='unavailable';result.note='Record verified manufacturer and model before public search.';return result;}
 if(!available){result.searchStatus='unavailable';result.note='No authorized research credential is configured. Use local sources or the supplier portal.';return result;}
 // Durable global/user request reservation: no paid-provider loop or retry
 // storm. Serialize reservations and count attempts, including failures.
 const reserved=await db.$transaction(async tx=>{
  await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('iassetspro:engineering-source-search'))");
  const minute=new Date(Date.now()-60000),day=new Date(Date.now()-86400000);
  const [recent,daily,global]=await Promise.all([
    tx.auditLog.count({where:{entityType:'engineering_source_search',userId,createdAt:{gte:minute}}}),
    tx.auditLog.count({where:{entityType:'engineering_source_search',userId,createdAt:{gte:day}}}),
    tx.auditLog.count({where:{entityType:'engineering_source_search',createdAt:{gte:day}}}),
  ]);
  if(recent>=1||daily>=10||global>=100)return false;
  await tx.auditLog.create({data:{entityType:'engineering_source_search',entityId:asset.id,plantId:asset.plantId,userId,action:'search_attempt',newValues:JSON.stringify({provider:selected,explicitConsent:true})}});
  return true;
 });
 if(!reserved){result.searchStatus='limited';result.note='Search limit reached: one request per minute, ten per user per day and 100 application-wide. Local sources remain available.';return result;}
 try{
  if(selected==='gemini'){
   const grounded=await runSpecialist('research',[{role:'user',content:'Use Google Search to locate official manufacturer engineering manuals, CAD sources and parts catalogues for this public make/model query: '+query+'. Return sources only. Do not claim licensed access or exact installed-machine match.'}],{ground:true,maxTokens:1500},{userId,plantId:asset.plantId,assetId:asset.id},research);
   // Grounded Google answers and suggestions are displayed together for this prompt only.
   // Never harvest their links into the acquisition register, cache, crawl or download from them.
   result.groundedAnswer={text:grounded.text,citations:grounded.grounding,searchSuggestionsHtml:grounded.searchSuggestionsHtml!};
  }else{
  if(research.provider==='zai-api')await reserveSpecialist('research',research,{userId,plantId:asset.plantId,assetId:asset.id});
  const response=await fetch('https://api.z.ai/api/paas/v4/web_search',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({search_engine:'search-prime',search_query:query,count:12}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Search service not available');
  result.candidates=normalizeSourceResults(await readSearchResponse(response),asset.manufacturer,asset.model);
  }
  result.searchStatus='complete';result.note=result.groundedAnswer?'Grounded response with Google Search suggestions. Review the original supplier portal yourself; no automated collection of Google grounded links.':result.candidates.length?'Actual provider search results. Confirm exact model, revision, ownership and permitted use before obtaining a file.':'The search service returned no usable public source candidates. Check supplier portals or local documents.';
 }catch{result.searchStatus='unavailable';result.note='The configured search service could not return results. No AI-generated URLs were substituted. Use local sources or authorized supplier downloads.';}
 return result;
}
async function root(){
 const path=privateCadStorageRoot();
 if(!path)throw new SourceError('Protected engineering source storage is not configured',503);
 try{await assertPrivateCadStorageReady(path);}catch{throw new SourceError('Protected engineering storage is not safe',503);}
 return path;
}
function filePath(folder:string,id:string,format:string){return join(folder,id+'.source.'+format);}
async function acquire(req:NextRequest,asset:Asset,userId:string){
 const folder=await root();
 const form=await readBoundedMultipart(req,MAX_SOURCE_BYTES+1024*1024);
 const method=String(form.get('method')||'upload');
 if(!['upload','public-download'].includes(method)||form.get('authorized')!=='true')throw new SourceError('Confirm authorization to retain the exact engineering source',400);
 const referenceOnly=form.get('candidateReference')==='true';
 if(!referenceOnly&&![asset.manufacturer,asset.model,asset.serialNumber].every(x=>x?.trim()))throw new SourceError('Record the installed nameplate identity or select model-level reference retention',409);
 let notes:ReturnType<typeof validateAcquisitionNotes>;
 try{notes=validateAcquisitionNotes(form.get('revision'),form.get('authorization'));}catch(e){throw new SourceError((e as Error).message,400);}
 const rawUrl=String(form.get('sourceUrl')||'').trim();
 const url=rawUrl?safeSourceUrl(rawUrl):null;
 // Never persist access tokens, signed portal URLs, cookies or passwords.
 if(rawUrl&&(!url||url.search))throw new SourceError('Use the public supplier reference URL without query parameters, login tokens or credentials',400);
 let bytes:Buffer,filename:string,format:SourceExtension;
 try{
  if(method==='public-download'){
   const downloaded=await downloadPublicEngineeringSource(rawUrl);
   ({bytes,filename,format}=downloaded);
  }else{
   const file=form.get('file');
   if(!file||typeof file==='string'||file.size>MAX_SOURCE_BYTES)throw Error('Choose an original file up to 25 MB');
   ({filename,format}=validateSourceFilename(file.name));
   bytes=Buffer.from(await file.arrayBuffer());
   validateSourceBytes(bytes,format);
  }
  if(format==='glb')inspectSelfContainedGlb(bytes);
  if(isImageSource(format)){
   const image=sharp(bytes,{limitInputPixels:16000000,failOn:'error'});
   const info=await image.metadata(),expected=format==='jpg'?'jpeg':format;
   if(info.format!==expected||!info.width||!info.height||info.width*info.height>16000000||(info.pages||1)>1)throw Error('Unsupported, oversized or animated reference image');
   await image.resize(1,1).toBuffer();
  }
 }catch(e){throw new SourceError(e instanceof Error?e.message:'Unable to acquire source',400);}
 const id=randomUUID();
 const record:AcquiredSource={id,filename,format,size:bytes.length,sha256:sha(bytes),sourceUrl:url?.href||null,...notes,acquiredAt:new Date().toISOString(),method:method as AcquiredSource['method'],identityScope:referenceOnly?'model_candidate':'installed_identity_recorded'};
 const path=filePath(folder,id,format);
 let written=false;
 // Serialize storage reservations against the machine; retain all originals,
 // but cap the per-machine register rather than silently deleting evidence.
 await db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT id FROM "assets" WHERE id = ${asset.id} FOR UPDATE`;
  const current=await tx.asset.findUnique({where:{id:asset.id},select});
  if(!current?.isActive||current.plantId!==asset.plantId||current.manufacturer!==asset.manufacturer||current.model!==asset.model||current.serialNumber!==asset.serialNumber)throw new SourceError('Machine identity changed; refresh before acquiring sources',409);
  const count=await tx.auditLog.count({where:{entityType:entity,entityId:asset.id,plantId:asset.plantId,action:'acquire'}});
  if(count>=100)throw new SourceError('Original source register is full; contact the engineering administrator',409);
  await writeFile(path,bytes,{flag:'wx',mode:0o600});
  written=true;
  await tx.auditLog.create({data:{entityType:entity,entityId:asset.id,plantId:asset.plantId,userId,action:'acquire',
   newValues:JSON.stringify({...record,identity:{manufacturer:asset.manufacturer,model:asset.model,serialNumber:asset.serialNumber},authenticityCertified:false})}});
 },{timeout:20000}).catch(async error=>{if(written)await unlink(path).catch(()=>{});throw error;});
 return record;
}
async function referenceMarkers(asset:Asset,sourceId:string,actorId?:string,input?:unknown,expectedRevision?:unknown){
 if(!uuid.test(sourceId))throw new SourceError('Invalid image reference',400);
 const source=(await listFiles(asset)).find(x=>x.id===sourceId);
 if(!source||!isImageSource(source.format))throw new SourceError('Protected image reference not found',404);
 const entityType='machine_reference_markers';
 if(!actorId){
  const row=await db.auditLog.findFirst({where:{entityType,entityId:sourceId,plantId:asset.plantId},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,newValues:true}});
  const value=parse(row?.newValues||null);
  return {sourceId,revision:row?.id||null,markers:value.assetId===asset.id&&Array.isArray(value.markers)?value.markers:[]};
 }
 if(expectedRevision!==null&&(typeof expectedRevision!=='string'||expectedRevision.length>128||!expectedRevision))throw new SourceError('Load the saved reference markers before editing',400);
 if(!Array.isArray(input)||input.length>60)throw new SourceError('At most 60 component markers are supported',400);
 const markers:ReferenceMarker[]=input.map(x=>{
  if(!x||typeof x!=='object'||typeof x.componentId!=='string'||x.componentId.length>128||typeof x.x!=='number'||typeof x.y!=='number'||!Number.isFinite(x.x)||!Number.isFinite(x.y)||x.x<0||x.x>1||x.y<0||x.y>1)throw new SourceError('Invalid reference marker',400);
  return {componentId:x.componentId,x:x.x,y:x.y};
 });
 const ids=[...new Set(markers.map(m=>m.componentId))];
 if(ids.length!==markers.length)throw new SourceError('Select unique components from this machine only',400);
 const revision=await db.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))','iassetspro:reference-markers:'+sourceId);
  const previous=await tx.auditLog.findFirst({where:{entityType,entityId:sourceId,plantId:asset.plantId},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}});
  if((previous?.id||null)!==expectedRevision)throw new SourceError('Reference markers changed since you opened the image. Reload saved markers before editing again.',409);
  if(await tx.componentRegistry.count({where:{id:{in:ids},assetId:asset.id}})!==ids.length)throw new SourceError('Select unique components from this machine only',400);
  const saved=await tx.auditLog.create({data:{entityType,entityId:sourceId,userId:actorId,plantId:asset.plantId,action:'map_reference',newValues:JSON.stringify({assetId:asset.id,markers,evidenceStatus:'model_reference_only'})},select:{id:true}});
  return saved.id;
 });
 return {sourceId,markers,revision};
}
async function run(req:NextRequest,ctx:Context,write:boolean){
 try{
  const {asset,session}=await authorize(req,ctx,write);
  const canView=isAdmin(session)||hasPermission(session,'documents.view');
  if(!write){
   const markerId=req.nextUrl.searchParams.get('markers');
   if(markerId)return ok(await referenceMarkers(asset,markerId));
   const id=req.nextUrl.searchParams.get('file');
   if(!id)return ok(await searchSources(asset,session.userId,false,canView));
   if(!uuid.test(id))return fail('Invalid engineering source ID',400);
   const record=(await listFiles(asset)).find(x=>x.id===id);
   if(!record)return fail('Original source not found',404);
   const handle=await open(filePath(await root(),record.id,record.format),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   let bytes:Buffer;
   try{
    const info=await handle.stat();
    if(!info.isFile()||info.nlink!==1||info.size!==record.size||info.size>MAX_SOURCE_BYTES||(info.mode&0o077)!==0)throw new SourceError('Stored source metadata mismatch',409);
    bytes=await handle.readFile();
    const after=await handle.stat();
    if(after.size!==info.size||after.mtimeMs!==info.mtimeMs||after.ctimeMs!==info.ctimeMs||sha(bytes)!==record.sha256)throw new SourceError('Stored source integrity mismatch',409);
   }finally{await handle.close();}
   return new NextResponse(new Uint8Array(bytes),{headers:{...headers,'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="'+record.filename+'"','X-Content-Type-Options':'nosniff','Content-Length':String(bytes.length)}});
  }
  if(req.headers.get('content-type')?.startsWith('multipart/form-data'))return ok(await acquire(req,asset,session.userId),201);
  const body=await readBoundedJsonObject(req,24*1024);
  if(body.action==='map-reference'&&typeof body.sourceId==='string')return ok(await referenceMarkers(asset,body.sourceId,session.userId,body.markers,body.expectedRevision));
  if(body.action!=='search'||body.confirmPublicSearch!==true)return fail('Explicit public search confirmation required',400);
  const publicName=typeof body.publicName==='string'?body.publicName.trim():undefined;
  if(publicName&&publicName.length>180)return fail('Public machine name must be at most 180 characters',400);
  return ok(await searchSources(asset,session.userId,true,canView,publicName));
 }catch(e){
  if(e instanceof SourceError||e instanceof BoundedJsonError||e instanceof MultipartUploadError)return fail(e.message,e.status);
  return fail('Engineering source operation failed; no source authenticity was established',500);
 }
}
export function GET(req:NextRequest,ctx:Context){return run(req,ctx,false);}
export function POST(req:NextRequest,ctx:Context){return run(req,ctx,true);}
