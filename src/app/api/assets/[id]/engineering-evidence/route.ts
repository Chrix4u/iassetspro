import {createHash,randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {NextRequest,NextResponse} from 'next/server';
import {db} from '@/lib/db';
import {getSession,hasPermission,isAdmin} from '@/lib/auth';
import {getPlantScope,canAccessPlantStrict} from '@/lib/plant-scope';
import {readBoundedJsonObject,BoundedJsonError} from '@/lib/smart-anatomy/bounded-json';
import {validateOemSourceIdentity} from '@/lib/smart-anatomy/oem-identity';
import {machinePhotoViewLabel} from '@/lib/machine-photo-views';
import {assertPrivateCadStorageReady,privateCadStorageRoot} from '@/lib/smart-anatomy/private-cad-storage';
import {validateEvidenceSubmission,validateEvidenceReviewNote,canSubmitEvidence,canApproveEvidence,
  type EvidenceRecord,type EvidenceStatus,type EvidenceSubmission,type EvidenceOption} from '@/lib/assets/machine-engineering-evidence';

export const dynamic='force-dynamic';
const entityType='machine_engineering_evidence';
const assetSelect={id:true,plantId:true,manufacturer:true,model:true,serialNumber:true,specification:true} as const;
type Asset=Prisma.AssetGetPayload<{select:typeof assetSelect}>;
type Client=Prisma.TransactionClient;
const reply=(data:unknown,status=200)=>NextResponse.json({success:true,data},{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status,headers:{'Cache-Control':'private, no-store'}});
class ReviewError extends Error{constructor(message:string,public status=409){super(message);}}
function parse(raw:string|null):Record<string,unknown>{
  try{const value=JSON.parse(raw||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}
}
async function collect(tx:Client,asset:Asset){
  const [photos,models,parts,locations,points]=await Promise.all([
    tx.componentVisual.findMany({where:{assetId:asset.id,isActive:true,visualType:{in:['photo','technical_2d']},sourceProvider:'uploaded'},select:{id:true,title:true,visualType:true,imageUrl:true,hotspotData:true,cameraData:true,updatedAt:true},orderBy:{id:'asc'},take:501}),
    tx.assetModel.findMany({where:{assetId:asset.id,isActive:true,filePath:{startsWith:'/api/smart-anatomy/models/'}},select:{id:true,name:true,filePath:true,updatedAt:true},orderBy:{id:'asc'},take:101}),
    tx.componentRegistry.findMany({where:{assetId:asset.id,lifecycleStatus:{not:'decommissioned'}},select:{id:true,parentId:true,componentCode:true,name:true,componentType:true,manufacturer:true,modelNumber:true,serialNumber:true,specification:true,lifecycleStatus:true},orderBy:{id:'asc'},take:5001}),
    tx.assetFunctionalLocationAssignment.findMany({where:{assetId:asset.id,endedAt:null},select:{functionalLocationId:true,functionalLocation:{select:{id:true,plantId:true,status:true,hierarchySystem:{select:{isActive:true,isPrimary:true}},hierarchyLevel:{select:{isActive:true,allowAssetAssignment:true}}}}},orderBy:{id:'asc'},take:101}),
    tx.componentInspectionPoint.findMany({where:{isActive:true,component:{assetId:asset.id,lifecycleStatus:{not:'decommissioned'}}},select:{id:true,inspectionType:true,description:true,normalRange:true},orderBy:{id:'asc'},take:5001}),
  ]);
  if(photos.length>500||models.length>100||parts.length>5000||locations.length>100||points.length>5000)
    throw new ReviewError('Evidence register exceeds this review workspace limit; ask administrator to review the machine in smaller documented scopes',422);
  const componentIds=new Set(parts.filter(p=>p.lifecycleStatus!=='uncommissioned').map(p=>p.id));
  const options:EvidenceOption[]=[];
  const evidence=new Map<string,unknown>();
  for(const photo of photos){
    const drawing=photo.visualType==='technical_2d';
    const pattern=drawing?/^\/private-component-photos\/factory-drawing-[0-9a-f-]{36}\.(?:png|jpg|webp)$/i:/^\/private-component-photos\/factory-photo-[0-9a-f-]{36}\.(?:png|jpg|webp)$/i;
    if(!pattern.test(photo.imageUrl))continue;
    const sourceReference=parse(photo.cameraData).sourceReference;
    if(drawing&&(typeof sourceReference!=='string'||sourceReference.trim().length<12))continue;
    let markers:unknown;
    try{markers=JSON.parse(photo.hotspotData||'[]');}catch{continue;}
    if(!Array.isArray(markers)||!markers.length||markers.length>60||!markers.every(x=>
      x&&typeof x==='object'&&componentIds.has(x.componentId)&&typeof x.x==='number'&&x.x>=0&&x.x<=1&&typeof x.y==='number'&&x.y>=0&&x.y<=1))continue;
    options.push({id:photo.id,title:photo.title,route:'photo-2d',description:(drawing?'Protected 2D drawing — not an actual photograph or 3D geometry':machinePhotoViewLabel(photo.cameraData))+' · '+markers.length+' registered component marker(s)'});
    const markedComponents=new Set<string>(markers.map(marker=>marker.componentId));
    evidence.set(photo.id,{photo,linkedParts:parts.filter(part=>markedComponents.has(part.id)).map(({lifecycleStatus,...part})=>part)});
  }
  let cadReady=false;
  const root=privateCadStorageRoot();
  if(root){try{await assertPrivateCadStorageReady(root);cadReady=true;}catch{/* no private CAD review when storage is unsafe */}}
  if(cadReady&&models.length){
    const audits=await tx.auditLog.findMany({where:{entityType:'asset_model',entityId:{in:models.map(x=>x.id)},action:{in:['create','update','withdraw']}},select:{entityId:true,action:true,newValues:true},orderBy:[{createdAt:'desc'},{id:'desc'}]});
    for(const model of models){
      if(model.filePath!=='/api/smart-anatomy/models/'+model.id+'/file')continue;
      const records=audits.filter(x=>x.entityId===model.id);
      if(records.some(x=>x.action==='withdraw'))continue;
      const source=parse(records.filter(x=>x.action==='create').at(-1)?.newValues??null);
      const approval=records.filter(x=>x.action==='update').map(x=>parse(x.newValues)).find(x=>x.independentEngineerReview===true&&x.isActive===true);
      if(!approval||approval.uploadedGlbIntegrityVerified!==true)continue;
      const route=source.sourceOrigin==='licensed-oem'?'oem-cad':source.sourceOrigin==='site-owned-scan'?'site-scan':null;
      if(!route)continue;
      if(route==='oem-cad'){
        if(!source.sourceMachineClaim||typeof source.sourceMachineClaim!=='object'||
          !validateOemSourceIdentity(source.sourceMachineClaim as Record<string,unknown>,asset).valid||
          (source.conversionEvidence&&approval.originalCadFileChecksumVerified!==true))continue;
      }
      if(route==='site-scan'&&(approval.scanCapturedMachineVerified!==true||approval.scanScaleReviewed!==true))continue;
      options.push({id:model.id,title:model.name,route,description:route==='oem-cad'?'Independently reviewed source revision; human authenticity attestation still required':'Independently reviewed exterior scan; hidden geometry not verified'});
      evidence.set(model.id,{model,source,approval});
    }
  }
  const primary=locations.filter(x=>x.functionalLocation.status==='active'&&x.functionalLocation.plantId===asset.plantId&&
    x.functionalLocation.hierarchySystem.isActive&&x.functionalLocation.hierarchySystem.isPrimary&&
    x.functionalLocation.hierarchyLevel.isActive&&x.functionalLocation.hierarchyLevel.allowAssetAssignment);
  const fingerprint=(record:EvidenceSubmission)=>{
    if(!record.evidenceIds.every(id=>options.some(o=>o.id===id&&o.route===record.route)))return null;
    // Snapshot only reviewed stable configuration, not operational counters or WO progress.
    return createHash('sha256').update(JSON.stringify({
      asset:{id:asset.id,plantId:asset.plantId,manufacturer:asset.manufacturer,model:asset.model,serialNumber:asset.serialNumber,
        ...(record.scopes.includes('parameters')?{specification:asset.specification}:{})},
      ...(record.scopes.includes('location')?{primary}:{}),
      ...(record.scopes.includes('hierarchy')?{parts:parts.map(({lifecycleStatus,...part})=>({...part,uncommissioned:lifecycleStatus==='uncommissioned'}))}:{}),
      ...(record.scopes.includes('parameters')?{points}:{}),
      route:record.route,scopes:record.scopes,evidence:record.evidenceIds.map(id=>evidence.get(id)),
    })).digest('hex');
  };
  return {options,fingerprint,primaryCount:primary.length,partCount:parts.length};
}
async function state(tx:Client,asset:Asset,actor:string){
  const entries=await tx.auditLog.findMany({where:{entityType,entityId:asset.id,plantId:asset.plantId},orderBy:[{createdAt:'desc'},{id:'desc'}],take:50,
    select:{id:true,action:true,newValues:true,userId:true,createdAt:true,user:{select:{fullName:true}}}});
  const latest=entries[0];
  const record=latest?parse(latest.newValues) as unknown as EvidenceRecord:null;
  const inventory=await collect(tx,asset);
  let status:EvidenceStatus=latest?(latest.action==='submit'?'pending':latest.action==='approve'?'approved':latest.action==='reject'?'rejected':latest.action==='revoke'?'revoked':'stale'):'none';
  if(record&&(status==='pending'||status==='approved')){
    try{if(inventory.fingerprint(record)!==record.fingerprint)status='stale';}catch{status='stale';}
  }
  return {asset:{id:asset.id,manufacturer:asset.manufacturer,model:asset.model,serialNumber:asset.serialNumber},
    status,latestEventId:latest?.id||null,record,options:inventory.options,
    canReview:!!record&&canApproveEvidence(status,record.submittedBy,actor),
    history:entries.map(e=>({id:e.id,action:e.action,actor:e.user.fullName||e.userId,at:e.createdAt.toISOString(),record:parse(e.newValues) as unknown as EvidenceRecord})),
    inventory};
}
async function handle(req:NextRequest,params:Promise<{id:string}>,write:boolean){
  const session=getSession(req);
  if(!session)return fail('Not authenticated',401);
  if(!isAdmin(session)&&!hasPermission(session,'digital_twin.manage'))return fail('Engineering evidence requires Digital Twin management permission',403);
  const scope=await getPlantScope(req,session);
  if(scope.denyAccess)return fail('Access denied',403);
  const {id}=await params;
  if(!id||id.length>128)return fail('Invalid machine',400);
  try{
    const asset=await db.asset.findUnique({where:{id},select:assetSelect});
    if(!asset||!canAccessPlantStrict(scope,asset.plantId))return fail('Machine not found in authorized plant',404);
    if(!write){
      const {inventory,...result}=await state(db,asset,session.userId);
      return reply(result);
    }
    if(!isAdmin(session)&&!scope.isSystemWide&&scope.accessLevel!=='write'&&scope.accessLevel!=='admin'){
      const membership=await db.userPlant.findFirst({where:{userId:session.userId,plantId:asset.plantId},select:{accessLevel:true}});
      if(!membership||!['write','admin'].includes(membership.accessLevel))return fail('Plant write access required',403);
    }
    const body=await readBoundedJsonObject(req,16*1024);
    if(!['submit','approve','reject','revoke'].includes(String(body.action)))return fail('Invalid review action',400);
    const action=String(body.action);
    let submission:EvidenceSubmission|undefined,note:string|undefined;
    try{
      if(action==='submit')submission=validateEvidenceSubmission(body);
      else note=validateEvidenceReviewNote(body.note);
    }catch(e){return fail(e instanceof Error?e.message:'Invalid review evidence',400);}
    const result=await db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "assets" WHERE id = ${id} FOR UPDATE`;
      const locked=await tx.asset.findUnique({where:{id},select:assetSelect});
      if(!locked||locked.plantId!==asset.plantId||!canAccessPlantStrict(scope,locked.plantId))throw new ReviewError('Machine or plant changed; refresh',409);
      const current=await state(tx,locked,session.userId);
      if(body.expectedEventId!==current.latestEventId)throw new ReviewError('Evidence review changed; refresh before continuing');
      let record:EvidenceRecord;
      const now=new Date().toISOString();
      if(action==='submit'&&submission){
        if(!canSubmitEvidence(current.status))throw new ReviewError('Resolve the current review or revoke the approved revision first');
        if(![locked.manufacturer,locked.model,locked.serialNumber].every(v=>v?.trim()))throw new ReviewError('Record the actual nameplate manufacturer, model and serial first');
        if(submission.scopes.includes('location')&&!current.inventory.primaryCount)throw new ReviewError('Assign the active primary machine location before including location review');
        if(submission.scopes.includes('hierarchy')&&!current.inventory.partCount)throw new ReviewError('Register the actual component hierarchy before including hierarchy review');
        const fingerprint=current.inventory.fingerprint(submission);
        if(!fingerprint)throw new ReviewError('Select eligible evidence belonging to this machine and visual route');
        record={...submission,revision:randomUUID(),fingerprint,submittedBy:session.userId,submittedAt:now};
      }else{
        if(!current.record)throw new ReviewError('No engineering evidence review exists');
        record={...current.record};
        if(action==='approve'||action==='reject'){
          if(!current.canReview)throw new ReviewError('A different authorized engineer must review the unchanged pending revision');
          if(action==='approve'&&body.attested!==true)throw new ReviewError('Confirm that the selected scope and actual source were independently witnessed',400);
          record={...record,reviewedBy:session.userId,reviewedAt:now,reviewNote:note};
        }else if(action==='revoke'){
          if(!['pending','approved','stale'].includes(current.status))throw new ReviewError('This revision is not active');
          record={...record,revokedBy:session.userId,revokedAt:now,revocationReason:note};
        }else throw new ReviewError('Invalid review action',400);
      }
      await tx.auditLog.create({data:{entityType,entityId:id,plantId:locked.plantId,userId:session.userId,action,newValues:JSON.stringify(record)}});
      return {revision:record.revision,action};
    },{timeout:20000});
    return reply(result,action==='submit'?201:200);
  }catch(error){
    if(error instanceof ReviewError||error instanceof BoundedJsonError)return fail(error.message,error.status);
    console.error('[machine engineering evidence]',error);
    return fail('Unable to load or save engineering evidence',500);
  }
}
export function GET(req:NextRequest,{params}:{params:Promise<{id:string}>}){return handle(req,params,false);}
export function POST(req:NextRequest,{params}:{params:Promise<{id:string}>}){return handle(req,params,true);}
