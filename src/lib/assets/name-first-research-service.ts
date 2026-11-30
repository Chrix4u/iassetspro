import {db} from '@/lib/db';
import {getSpecialistConfig,reserveSpecialist,runSpecialist,SpecialistError} from '@/lib/ai/industrial-client';
import {resolveProviderKey} from '@/lib/ai/industrial-credentials';
import {normalizeSourceResults} from './engineering-source-discovery';
import {machineNameQuery,displayOnlyGeminiResearch,type NameResearch,type NameResearchResult} from './name-first-research';
export async function researchPublicMachineName(name:string,actor:{userId:string;plantId:string}):Promise<NameResearchResult>{
 const result:NameResearch={status:'unavailable',provider:null,candidates:[],note:'Public research unavailable. The draft contains unverified suggestions only.',checkedAt:new Date().toISOString()};
 try{
  const {legacy,profiles}=await getSpecialistConfig();
  const profile=profiles.research;
  const selected=profile.provider==='gemini'?'gemini':profile.provider==='zai-api'||profile.provider==='legacy'&&legacy?.provider==='zai-api'?'zai-api':null;
  if(!selected)return {research:result};
  result.provider=selected==='gemini'?'gemini':'zai';
  const key=resolveProviderKey(selected,legacy);
  if(!key)return {research:{...result,note:'The selected research credential is not configured.'}};
  const reserved=await db.$transaction(async tx=>{
   await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('iassetspro:engineering-source-search'))");
   const minute=new Date(Date.now()-60000),day=new Date(Date.now()-86400000),where={entityType:'engineering_source_search'};
   const [recent,daily,global]=await Promise.all([
    tx.auditLog.count({where:{...where,userId:actor.userId,createdAt:{gte:minute}}}),
    tx.auditLog.count({where:{...where,userId:actor.userId,createdAt:{gte:day}}}),
    tx.auditLog.count({where:{...where,createdAt:{gte:day}}}),
   ]);
   if(recent>=1||daily>=10||global>=100)return false;
   await tx.auditLog.create({data:{...where,entityId:'name-first-draft',userId:actor.userId,plantId:actor.plantId,action:'search_attempt',newValues:JSON.stringify({provider:selected,explicitConsent:true})}});
   return true;
  });
  if(!reserved)return {research:{...result,status:'limited',note:'Public search quota reached; draft can proceed without evidence.'}};
  if(selected==='gemini'){
   const grounded=await runSpecialist('research',[{role:'user',content:'Research this public equipment query using Google Search: '+machineNameQuery(name)+'. Explain candidate manufacturers, variants, technical documentation, parts catalogues, reference images and available CAD. Distinguish uncertain identity from verified facts. Do not claim an exact installed-machine match or licensed access.'}],{ground:true,maxTokens:1800},actor,profile);
   return displayOnlyGeminiResearch({text:grounded.text,citations:grounded.grounding,searchSuggestionsHtml:grounded.searchSuggestionsHtml!},result.checkedAt!);
  }
  if(profile.provider==='zai-api')await reserveSpecialist('research',profile,actor);
  const response=await fetch('https://api.z.ai/api/paas/v4/web_search',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({search_engine:'search-prime',search_query:machineNameQuery(name),count:12}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Search service unavailable');
  const reader=response.body?.getReader();if(!reader)throw Error('Empty response');
  const chunks:Uint8Array[]=[];let count=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;count+=value.length;if(count>1024*1024){await reader.cancel();throw Error('Response too large');}chunks.push(value);}}finally{reader.releaseLock();}
  const candidates=normalizeSourceResults(JSON.parse(Buffer.concat(chunks).toString('utf8')),null,null);
  return {research:{...result,candidates,status:candidates.length?'complete':'no-results',note:candidates.length?'Public source candidates found. Excerpts informed the draft; exact model, revision and installed configuration still require review.':'No usable public source candidates were returned. No sources were invented.'}};
 }catch(error){return {research:{...result,status:error instanceof SpecialistError&&error.status===429?'limited':'unavailable',note:error instanceof SpecialistError?error.message+' No source evidence was retained.':result.note}};}
}
