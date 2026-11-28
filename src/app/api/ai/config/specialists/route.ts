import {resolveProviderKey,credentialStatus,type CredentialProvider} from '@/lib/ai/industrial-credentials';
import {NextRequest,NextResponse} from 'next/server';
import {db} from '@/lib/db';
import {getSession,hasPermission,isAdmin} from '@/lib/auth';
import {readBoundedJsonObject,BoundedJsonError} from '@/lib/smart-anatomy/bounded-json';
import {readProfiles,validateProfiles,capabilities,credentialNames,type Capability} from '@/lib/ai/industrial-profiles';
import {getSpecialistConfig,callSpecialist,reserveSpecialist,SpecialistError} from '@/lib/ai/industrial-client';
import {invalidateAIConfigCache} from '@/lib/ai-client';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const ok=(data:unknown)=>NextResponse.json({success:true,data},{headers});
const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status,headers});
async function snapshot(){
 const {legacy,profiles}=await getSpecialistConfig();
 const credentials=Object.fromEntries(Object.keys(credentialNames).map(provider=>[provider,credentialStatus(provider as CredentialProvider,legacy).configured]));
 const now=new Date(),day=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())),month=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
 const usage=await Promise.all(capabilities.map(async cap=>({cap,daily:await db.auditLog.count({where:{entityType:'industrial_ai_usage',action:cap,createdAt:{gte:day}}}),monthly:await db.auditLog.count({where:{entityType:'industrial_ai_usage',action:cap,createdAt:{gte:month}}})})));
 return {profiles,credentials,revision:legacy?.updatedAt.toISOString()||null,usage};
}
export async function GET(req:NextRequest){
 const session=getSession(req);if(!session)return fail('Not authenticated',401);
 if(!isAdmin(session)&&!hasPermission(session,'system_settings.view'))return fail('Settings access required',403);
 try{return ok(await snapshot());}catch{return fail('Unable to load specialist AI settings',500);}
}
export async function POST(req:NextRequest){
 const session=getSession(req);if(!session)return fail('Not authenticated',401);
 if(!isAdmin(session)&&!hasPermission(session,'system_settings.update'))return fail('Settings update access required',403);
 try{
  const body=await readBoundedJsonObject(req,16384);
  if(body.action==='save'){
   let profiles;try{profiles=validateProfiles(body.profiles);}catch(e){return fail((e as Error).message,400);}
   const changed=await db.$transaction(async tx=>{
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('iassetspro:ai-config'))");
    const row=await tx.aiConfig.findFirst({where:{isActive:true}});
    if((row?.updatedAt.toISOString()||null)!==body.revision)return false;
    let settings:Record<string,unknown>={};
    try{settings=JSON.parse(row?.generationSettings||'{}');}catch{}
    if(!settings||typeof settings!=='object'||Array.isArray(settings))settings={};
    const generationSettings=JSON.stringify({...settings,industrialAIProfiles:profiles});
    if(row)await tx.aiConfig.update({where:{id:row.id},data:{generationSettings}});
    else await tx.aiConfig.create({data:{isActive:true,createdById:session.userId,generationSettings}});
    await tx.auditLog.create({data:{userId:session.userId,action:'update',entityType:'industrial_ai_profiles',entityId:row?.id||'system',newValues:JSON.stringify(profiles)}});
    return true;
   });
   if(!changed)return fail('AI settings changed; reload before saving',409);
   invalidateAIConfigCache();return ok(await snapshot());
  }
  if(body.action==='test'){
   if(body.confirmUsage!==true||!capabilities.includes(body.capability as Capability))return fail('Choose a capability and confirm provider usage',400);
   const cap=body.capability as Capability,{legacy,profiles}=await getSpecialistConfig(),profile=profiles[cap];
   if(['legacy','disabled'].includes(profile.provider))return fail('Save an enabled specialist profile first',400);
   const image=cap==='image'||cap==='economyImage';
   const key=resolveProviderKey(profile.provider,legacy,image);
   if(!key)return fail('Save the provider credential in AI Configuration before testing',400);
   if(cap==='research')return fail('Test grounded research from the engineering source workspace so required search suggestions and citations are displayed',400);
   await reserveSpecialist(cap,profile,{userId:session.userId});
   const started=Date.now();
   const result=await callSpecialist(profile,key,[{role:'user',content:image?'One simple blue circle on a white background. No confidential content.':'Reply with OK.'}],{image,resolution:'1K',maxTokens:128});
   return ok({provider:result.provider,model:result.model,responseTime:Date.now()-started,receivedImage:!!result.image,groundedSources:result.grounding.length,mode:cap==='vision'||cap==='documents'?'text connectivity only; test actual input in machine workspace':'requested capability output'});
  }
  return fail('Unknown action',400);
 }catch(e){if(e instanceof BoundedJsonError)return fail(e.message,e.status);if(e instanceof SpecialistError)return fail(e.message,e.status===429?429:400);return fail('Specialist AI settings operation failed',500);}
}
