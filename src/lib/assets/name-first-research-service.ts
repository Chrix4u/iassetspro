import {db} from '@/lib/db';
import {getSpecialistConfig,reserveSpecialist} from '@/lib/ai/industrial-client';
import {resolveProviderKey} from '@/lib/ai/industrial-credentials';
import {normalizeSourceResults} from './engineering-source-discovery';
import {machineNameQuery,type NameResearch} from './name-first-research';
export async function researchPublicMachineName(name:string,actor:{userId:string;plantId:string}):Promise<NameResearch>{
 const result:NameResearch={status:'unavailable',provider:null,candidates:[],note:'Public research unavailable. The draft contains unverified suggestions only.',checkedAt:new Date().toISOString()};
 try{
  const {legacy,profiles}=await getSpecialistConfig();
  const profile=profiles.research;
  if(!(profile.provider==='zai-api'||profile.provider==='legacy'&&legacy?.provider==='zai-api'))return result;
  const key=resolveProviderKey('zai-api',legacy);
  if(!key)return result;
  result.provider='zai';
  const reserved=await db.$transaction(async tx=>{
   await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('iassetspro:engineering-source-search'))");
   const minute=new Date(Date.now()-60000),day=new Date(Date.now()-86400000),where={entityType:'engineering_source_search'};
   const [recent,daily,global]=await Promise.all([
    tx.auditLog.count({where:{...where,userId:actor.userId,createdAt:{gte:minute}}}),
    tx.auditLog.count({where:{...where,userId:actor.userId,createdAt:{gte:day}}}),
    tx.auditLog.count({where:{...where,createdAt:{gte:day}}}),
   ]);
   if(recent>=1||daily>=10||global>=100)return false;
   await tx.auditLog.create({data:{...where,entityId:'name-first-draft',userId:actor.userId,plantId:actor.plantId,action:'search_attempt',newValues:JSON.stringify({provider:'zai-api',explicitConsent:true})}});
   return true;
  });
  if(!reserved)return {...result,status:'limited',note:'Public search quota reached; draft can proceed without evidence.'};
  if(profile.provider==='zai-api')await reserveSpecialist('research',profile,actor);
  const response=await fetch('https://api.z.ai/api/paas/v4/web_search',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({search_engine:'search-prime',search_query:machineNameQuery(name),count:12}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Search service unavailable');
  const reader=response.body?.getReader();if(!reader)throw Error('Empty response');
  const chunks:Uint8Array[]=[];let count=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;count+=value.length;if(count>1024*1024){await reader.cancel();throw Error('Response too large');}chunks.push(value);}}finally{reader.releaseLock();}
  const candidates=normalizeSourceResults(JSON.parse(Buffer.concat(chunks).toString('utf8')),null,null);
  return {...result,candidates,status:candidates.length?'complete':'no-results',note:candidates.length?'Public source candidates found. Excerpts informed the draft; exact model, revision and installed configuration still require review.':'No usable public source candidates were returned. No sources were invented.'};
 }catch{return result;}
}
