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
  if(!body||typeof body!=='object'||Array.isArray(body))return fail('Invalid module update',400);
  if(Object.hasOwn(body,'isActive')||Object.hasOwn(body,'isSystemLicensed')||Object.hasOwn(body,'licensedAt')||Object.hasOwn(body,'licensedBy')||Object.hasOwn(body,'licenseKey')||Object.hasOwn(body,'validFrom')||Object.hasOwn(body,'validUntil'))return fail('Module licensing is reserved for the system owner',403);
  if(Object.keys(body).length!==1||typeof body.isEnabled!=='boolean')return fail('Only isEnabled (boolean) is accepted',400);
  const {isEnabled}=body;
  if(!isAdmin(session)&&!hasPermission(session,'modules.manage'))return fail('Activation authority required',403);
  return await db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`module-entitlement:${id}`}))`;
   const systemModule=await tx.systemModule.findUnique({where:{id},include:{companyModules:true}});
   if(!systemModule)return fail('Module not found',404);
   if(isControlPlaneCoreModule(systemModule.code))return fail('Core platform modules cannot be changed',400);
   const localRows=systemModule.companyModules.filter(row=>row.companyId==='__default__'||row.companyId===null);
   if(localRows.length>1||localRows.length!==systemModule.companyModules.length)return fail('Ambiguous company module records require owner review',409);
   const current=pickEffectiveCompanyModule(localRows);
   const now=new Date();
   if(!current||!isSystemModuleLicensed(systemModule,now))return fail('Module must be licensed by the system owner before activation or deactivation',400);
   if(current.activationLocked&&!isEnabled&&current.isEnabled)return fail('Module activation is locked and cannot be changed',400);
   const data={isEnabled,activatedAt:isEnabled?(current.isEnabled&&current.activatedAt?current.activatedAt:now):null,activatedBy:isEnabled?(current.isEnabled?current.activatedBy:session.userId):null};
   const updated=await tx.companyModule.update({where:{id:current.id},data});
   await tx.auditLog.create({data:{userId:session.userId,entityType:'module_activation',entityId:id,action:'update',oldValues:JSON.stringify({isEnabled:current.isEnabled}),newValues:JSON.stringify({code:systemModule.code,isEnabled:updated.isEnabled})}});
   const state={...systemModule,companyModules:[updated]};
   return NextResponse.json({success:true,data:{id,isActive:updated.isActive,isEnabled:updated.isEnabled,isLicensed:isSystemModuleLicensed(state,now),isOperational:isSystemModuleOperational(state,now),licensedAt:updated.licensedAt,activatedAt:updated.activatedAt}},{headers:{'Cache-Control':'private, no-store'}});
  });
 }catch(error){console.error('[modules/update] entitlement update failed',error instanceof Error?error.name:'Unknown');return fail('Failed to update module',500);}
}
export const PUT=handleUpdate;
export const PATCH=handleUpdate;
