import { isRepairsPilot } from '@/lib/installation-profile';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { isControlPlaneCoreModule, isSystemModuleLicensed, isSystemModuleOperational, pickEffectiveCompanyModule } from '@/lib/module-access';

const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status});
async function handleUpdate(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
  const session=getSession(request);
  if(!session)return fail('Not authenticated',401);
  if(isRepairsPilot())return fail('Installation entitlement is managed by the deployment owner',403);
  const {id}=await params;
  const body=await request.json().catch(()=>null);
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['isActive','isEnabled'].includes(k)))return fail('Invalid module update',400);
  const {isActive,isEnabled}=body;
  if((isActive===undefined&&isEnabled===undefined)||(isActive!==undefined&&typeof isActive!=='boolean')||(isEnabled!==undefined&&typeof isEnabled!=='boolean'))return fail('isActive or isEnabled (boolean) is required',400);
  if(isActive!==undefined&&!isAdmin(session)&&!hasPermission(session,'modules.activate'))return fail('Licensing authority required',403);
  if(isEnabled!==undefined&&!isAdmin(session)&&!hasPermission(session,'modules.manage'))return fail('Activation authority required',403);
  return await db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`module-entitlement:${id}`}))`;
   const systemModule=await tx.systemModule.findUnique({where:{id},include:{companyModules:true}});
   if(!systemModule)return fail('Module not found',404);
   if(isControlPlaneCoreModule(systemModule.code))return fail('Core platform modules cannot be changed',400);
   const localRows=systemModule.companyModules.filter(row=>row.companyId==='__default__'||row.companyId===null);
   if(!localRows.some(row=>row.companyId==='__default__')&&localRows.length>1)return fail('Ambiguous legacy company module records require administrative review',409);
   const current=pickEffectiveCompanyModule(localRows);
   if(current?.activationLocked&&(isActive===false||isEnabled===false))return fail('Module activation is locked and cannot be changed',400);
   const now=new Date();
   const vendorValid=systemModule.isSystemLicensed&&(!systemModule.validFrom||systemModule.validFrom<=now)&&(!systemModule.validUntil||systemModule.validUntil>=now);
   if((isActive===true||isEnabled===true)&&!vendorValid)return fail('Vendor license is unavailable or outside its validity period',400);
   const nextActive=isActive??current?.isActive??false;
   const licensedAt=isActive===true?(current?.isActive&&current.licensedAt?current.licensedAt:now):current?.licensedAt??null;
   const nextEnabled=nextActive?(isEnabled??current?.isEnabled??false):false;
   if(isEnabled===true&&(!nextActive||!licensedAt))return fail('Module must be licensed before activation',400);
   const data={isActive:nextActive,isEnabled:nextEnabled,licensedAt,licensedBy:isActive===true&&!current?.isActive?session.userId:current?.licensedBy??null,activatedAt:nextEnabled?(current?.isEnabled&&current.activatedAt?current.activatedAt:now):null,activatedBy:nextEnabled?(current?.isEnabled?current.activatedBy:session.userId):null};
   const updated=current?await tx.companyModule.update({where:{id:current.id},data}):await tx.companyModule.create({data:{systemModuleId:id,companyId:'__default__',...data}});
   await tx.auditLog.create({data:{userId:session.userId,entityType:'module_entitlement',entityId:id,action:'update',oldValues:JSON.stringify({isActive:current?.isActive??false,isEnabled:current?.isEnabled??false}),newValues:JSON.stringify({code:systemModule.code,isActive:updated.isActive,isEnabled:updated.isEnabled})}});
   const state={...systemModule,companyModules:[updated]};
   return NextResponse.json({success:true,data:{id,isActive:updated.isActive,isEnabled:updated.isEnabled,isLicensed:isSystemModuleLicensed(state,now),isOperational:isSystemModuleOperational(state,now),licensedAt:updated.licensedAt,activatedAt:updated.activatedAt}},{headers:{'Cache-Control':'private, no-store'}});
  });
 }catch(error){console.error('[modules/update] entitlement update failed',error instanceof Error?error.name:'Unknown');return fail('Failed to update module',500);}
}
export const PUT=handleUpdate;
export const PATCH=handleUpdate;
