import {NextRequest,NextResponse} from 'next/server';
import {db} from '@/lib/db';
import {getSession,isAdmin} from '@/lib/auth';
import {readBoundedJsonObject,BoundedJsonError} from '@/lib/smart-anatomy/bounded-json';
import {credentialProviders,credentialStatus,saveVaultCredential,vaultReady,validateCredential,resolveProviderKey,type CredentialProvider} from '@/lib/ai/industrial-credentials';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const ok=(data:unknown)=>NextResponse.json({success:true,data},{headers});
const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status,headers});
async function snapshot(){
 const legacy=await db.aiConfig.findFirst({where:{isActive:true},select:{provider:true,llmApiKey:true,imageApiKey:true}});
 return {ready:vaultReady(),providers:credentialProviders.map(p=>credentialStatus(p,legacy))};
}
export async function GET(req:NextRequest){
 const session=getSession(req);
 if(!session)return fail('Not authenticated',401);
 if(!isAdmin(session))return fail('Administrator access required',403);
 try{return ok(await snapshot());}catch{return fail('Unable to load provider credential status',500);}
}
export async function POST(req:NextRequest){
 const session=getSession(req);
 if(!session)return fail('Not authenticated',401);
 if(!isAdmin(session))return fail('Administrator access required',403);
 try{
  const body=await readBoundedJsonObject(req,8192);
  const provider=body.provider as CredentialProvider;
  if(!credentialProviders.includes(provider))return fail('Unsupported provider',400);
  if(body.action==='save'){
   if(body.confirm!==true)return fail('Confirm credential replacement for this provider',400);
   let key:string;try{key=validateCredential(body.key);}catch{return fail('Enter a valid API key without spaces or line breaks',400);}
   if(!vaultReady())return fail('Private credential vault is not provisioned safely; contact the server administrator',503);
   const changed=await db.$transaction(async tx=>{
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('iassetspro:ai-credential-vault'))");
    const legacy=await tx.aiConfig.findFirst({where:{isActive:true},select:{provider:true,llmApiKey:true,imageApiKey:true}});
    const status=credentialStatus(provider,legacy);
    if(status.source==='environment'||status.source==='unavailable'||status.updatedAt!==body.expectedUpdatedAt||status.source!==body.expectedSource)return false;
    // Audit intent without storing the key or ciphertext in the database.
    await tx.auditLog.create({data:{entityType:'industrial_ai_credential',entityId:provider,userId:session.userId,action:'replace_requested',newValues:JSON.stringify({provider,previousSource:status.source})}});
    saveVaultCredential(provider,key);
    return true;
   });
   if(!changed)return fail('Credential changed, is unavailable, or is server-managed; reload before editing',409);
   return ok(await snapshot());
  }
  if(body.action==='models'){
   if(provider!=='gemini'||body.confirm!==true)return fail('Confirm Gemini model discovery',400);
   const legacy=await db.aiConfig.findFirst({where:{isActive:true},select:{provider:true,llmApiKey:true,imageApiKey:true}});
   const key=resolveProviderKey(provider,legacy);
   if(!key)return fail('Save the Gemini credential first',400);
   // Limit model-list requests, no content generation and no customer data.
   const reserved=await db.$transaction(async tx=>{
    await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('iassetspro:ai-credential-vault'))");
    const n=await tx.auditLog.count({where:{entityType:'industrial_ai_credential',entityId:provider,action:'model_list',createdAt:{gte:new Date(Date.now()-60000)}}});
    if(n>=3)return false;
    await tx.auditLog.create({data:{entityType:'industrial_ai_credential',entityId:provider,userId:session.userId,action:'model_list'}});
    return true;
   });
   if(!reserved)return fail('Model discovery limit reached; retry later',429);
   try{
    const res=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',{headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!res.ok)return fail('Gemini model discovery returned HTTP '+res.status,res.status===429?429:400);
    const reader=res.body?.getReader();if(!reader)throw Error('Missing response');
    const chunks:Uint8Array[]=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;size+=value.length;if(size>1024*1024){await reader.cancel();throw Error('Response too large');}chunks.push(value);}}finally{reader.releaseLock();}
    const raw=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!Array.isArray(raw.models))throw Error('Invalid model catalogue');
    const models=raw.models.flatMap((item:{name?:unknown;displayName?:unknown;supportedGenerationMethods?:unknown})=>{
     if(typeof item?.name!=='string'||!/^models\/gemini-[A-Za-z0-9.-]+$/.test(item.name)||!Array.isArray(item.supportedGenerationMethods)||!item.supportedGenerationMethods.includes('generateContent'))return [];
     return [{id:item.name.slice(7),name:typeof item.displayName==='string'?item.displayName.slice(0,120):item.name.slice(7)}];
    }).slice(0,100);
    return ok({models,partial:!!raw.nextPageToken,note:'Model catalogue confirms credential access to listing only, not free-tier quota or image entitlement. No generation was requested.'});
   }catch{return fail('Gemini model discovery unavailable; check key, network and account permissions',502);}
  }
  return fail('Unknown credential action',400);
 }catch(e){if(e instanceof BoundedJsonError)return fail(e.message,e.status);return fail('Provider credential operation failed',500);}
}
