import {resolveProviderKey} from '@/lib/ai/industrial-credentials';
import {db} from '@/lib/db';
import {geminiDiscoveryError,readGeminiJson} from './gemini-discovery';
import {readProfiles,shouldFallback,type Capability,type SpecialistProfile} from './industrial-profiles';

type Message={role:'system'|'user'|'assistant';content:string};
export type InlineSource={mimeType:'image/png'|'image/jpeg'|'image/webp'|'application/pdf';data:string};
export type SpecialistResult={provider:string;model:string;text:string;image?:{base64:string;mimeType:string};grounding:{title:string;uri:string}[];searchSuggestionsHtml?:string};
export class SpecialistError extends Error{constructor(message:string,public status:number|null){super(message);}}
const MAX_RESPONSE=40*1024*1024;
async function responseJson(response:Response){
 if(!response.ok)throw new SpecialistError('AI provider returned HTTP '+response.status,response.status);
 const reader=response.body?.getReader();if(!reader)throw new SpecialistError('Empty AI provider response',null);
 let size=0;const chunks:Uint8Array[]=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(!value)continue;size+=value.length;if(size>MAX_RESPONSE){await reader.cancel();throw new SpecialistError('AI response exceeds size limit',400);}chunks.push(value);}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new SpecialistError('Invalid AI provider response',502);}
}
async function providerRequest(url:string,headers:Record<string,string>,body:unknown){
 try{const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(100000)});
  if(!response.ok&&url.startsWith('https://generativelanguage.googleapis.com/')){
   const payload=await readGeminiJson(response,64*1024).catch(()=>null);
   const safe=geminiDiscoveryError(response.status,payload);
   throw new SpecialistError(safe.message.replace('model discovery','the requested operation'),response.status);
  }
  return await responseJson(response);}
 catch(e){if(e instanceof SpecialistError)throw e;throw new SpecialistError('AI provider connection failed',null);}
}
export function geminiPayload(messages:Message[],options:{source?:InlineSource;image?:boolean;resolution?:'1K'|'2K'|'4K';aspectRatio?:'1:1'|'4:3'|'16:9';ground?:boolean;maxTokens?:number;temperature?:number}={}){
 const system=messages.filter(m=>m.role==='system').map(m=>({text:m.content}));
 const contents=messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}] as Array<{text:string}|{inlineData:InlineSource}>}));
 if(!contents.length)throw new SpecialistError('Missing AI input',400);
 if(options.source){const target=[...contents].reverse().find(m=>m.role==='user');if(!target)throw new SpecialistError('Missing user source request',400);target.parts.push({inlineData:options.source});}
 return {contents,...(system.length?{systemInstruction:{parts:system}}:{}),
 generationConfig:options.image?{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio:options.aspectRatio||'4:3',imageSize:options.resolution||'1K'}}:{temperature:options.temperature??0.2,maxOutputTokens:Math.min(32000,options.maxTokens||8000)},
 ...(options.ground?{tools:[{googleSearch:{}}]}:{})};
}
function extractGemini(data:unknown,model:string):SpecialistResult{
 const raw=data as {candidates?:Array<{content?:{parts?:Array<{text?:string;thought?:boolean;inlineData?:{data?:string;mimeType?:string}}>};groundingMetadata?:{groundingChunks?:Array<{web?:{uri?:string;title?:string}}> ;searchEntryPoint?:{renderedContent?:string}}}>};
 const candidate=raw?.candidates?.[0];const parts=candidate?.content?.parts||[];
 const image=parts.find(p=>!p.thought&&p.inlineData?.data&&/^image\/(png|jpeg|webp)$/.test(p.inlineData?.mimeType||''))?.inlineData;
 const grounding=(candidate?.groundingMetadata?.groundingChunks||[]).flatMap(c=>{
  const title=c.web?.title,uri=c.web?.uri;
  return typeof title==='string'&&typeof uri==='string'&&uri.startsWith('https://')?[{title:title.slice(0,240),uri:uri.slice(0,2048)}]:[];
 }).slice(0,20);
 const suggestions=candidate?.groundingMetadata?.searchEntryPoint?.renderedContent;
 return {provider:'gemini',model,...(typeof suggestions==='string'&&suggestions.length>0&&suggestions.length<=128000?{searchSuggestionsHtml:suggestions}:{}),text:parts.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('\n'),...(image?{image:{base64:image.data!,mimeType:image.mimeType!}}:{}),grounding};
}
const chatUrls:Record<string,string>={openai:'https://api.openai.com/v1/chat/completions','zai-api':'https://api.z.ai/api/paas/v4/chat/completions',groq:'https://api.groq.com/openai/v1/chat/completions',openrouter:'https://openrouter.ai/api/v1/chat/completions',cerebras:'https://api.cerebras.ai/v1/chat/completions'};
export async function callSpecialist(profile:SpecialistProfile,key:string,messages:Message[],options:Parameters<typeof geminiPayload>[1]={}):Promise<SpecialistResult>{
 if(!key)throw new SpecialistError('The selected provider credential is not configured',400);
 const {provider,model}=profile;
 if(provider==='gemini'){
  const result=extractGemini(await providerRequest('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{'x-goog-api-key':key},geminiPayload(messages,options)),model);
  if(options.image?!result.image:!result.text)throw new SpecialistError('Provider returned no requested output',502);
  if(options.ground&&(!result.grounding.length||!result.searchSuggestionsHtml))throw new SpecialistError('Provider returned incomplete grounded source or required search-suggestion metadata',502);
  return result;
 }
 if(options.ground)throw new SpecialistError('This provider requires its dedicated research adapter',400);
 if(options.image){
  if(options.source&&(provider!=='openai'||!model.startsWith('gpt-image')||options.source.mimeType==='application/pdf'))throw new SpecialistError('Reference-image generation requires native Gemini or compatible GPT Image',400);
  if(!['openai','zai-api'].includes(provider))throw new SpecialistError('Unsupported image provider',400);
  const prompt=messages.map(m=>m.content).join('\n');
  const gptImage=provider==='openai'&&model.startsWith('gpt-image');
  if(options.resolution&&options.resolution!=='1K')throw new SpecialistError('2K and 4K resolution require a compatible native Gemini image model',400);
  const size=gptImage&&(options.aspectRatio==='16:9'||options.aspectRatio==='4:3')?'1536x1024':'1024x1024';
  let raw;
  if(options.source){
   const form=new FormData();
   form.append('model',model);form.append('prompt',prompt);form.append('n','1');form.append('size',size);
   form.append('image',new Blob([new Uint8Array(Buffer.from(options.source.data,'base64'))],{type:options.source.mimeType}),'reference.'+(options.source.mimeType==='image/jpeg'?'jpg':options.source.mimeType==='image/webp'?'webp':'png'));
   try{raw=await responseJson(await fetch('https://api.openai.com/v1/images/edits',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,redirect:'error',signal:AbortSignal.timeout(100000)}));}
   catch(e){if(e instanceof SpecialistError)throw e;throw new SpecialistError('AI provider connection failed',null);}
  }else raw=await providerRequest(provider==='openai'?'https://api.openai.com/v1/images/generations':'https://api.z.ai/api/paas/v4/images/generations',{Authorization:'Bearer '+key},
   {model,prompt,n:1,size,...(provider==='openai'&&!gptImage?{response_format:'b64_json'}:{})});
  const image=raw?.data?.[0],base64=image?.b64_json||image?.base64;
  if(typeof base64!=='string')throw new SpecialistError('Specialist image provider did not return inline image bytes; use the native Gemini or compatible OpenAI model',502);
  return {provider,model,text:'',image:{base64,mimeType:'image/png'},grounding:[]};
 }
 if(provider==='anthropic'){
  if(options.source)throw new SpecialistError('Use native Gemini for document analysis',400);
  const data=await providerRequest('https://api.anthropic.com/v1/messages',{'x-api-key':key,'anthropic-version':'2023-06-01'},
    {model,max_tokens:Math.min(32000,options.maxTokens||8000),system:messages.filter(m=>m.role==='system').map(m=>m.content).join('\n'),messages:messages.filter(m=>m.role!=='system'),temperature:options.temperature??0.2});
  const text=(data?.content||[]).filter((x:{type:string})=>x.type==='text').map((x:{text:string})=>x.text).join('\n');
  if(!text)throw new SpecialistError('Provider returned no text',502);return {provider,model,text,grounding:[]};
 }
 const url=chatUrls[provider];if(!url)throw new SpecialistError('Unsupported specialist provider',400);
 if(options.source&&(provider!=='openai'||options.source.mimeType==='application/pdf'))throw new SpecialistError('Unsupported source for this provider',400);
 const outgoing=messages.map(m=>({role:m.role,content:options.source&&m.role==='user'?[{type:'text',text:m.content},{type:'image_url',image_url:{url:'data:'+options.source.mimeType+';base64,'+options.source.data}}]:m.content}));
 const raw=await providerRequest(url,{Authorization:'Bearer '+key},{model,messages:outgoing,max_tokens:Math.min(32000,options.maxTokens||8000),temperature:options.temperature??0.2});
 const text=raw?.choices?.[0]?.message?.content;if(typeof text!=='string'||!text)throw new SpecialistError('Provider returned no text',502);
 return {provider,model,text,grounding:[]};
}
export async function getSpecialistConfig(){
 const legacy=await db.aiConfig.findFirst({where:{isActive:true}});
 return {legacy,profiles:readProfiles(legacy?.generationSettings)};
}
/** Count attempts (including failure) before dispatch; prevents repeat/billed retries. No payload/credentials in audit. */
export async function reserveSpecialist(cap:Capability,profile:SpecialistProfile,actor?:{userId:string;plantId?:string|null;assetId?:string}){
 const userId=actor?.userId||(await db.aiConfig.findFirst({where:{isActive:true},select:{createdById:true}}))?.createdById;
 if(!userId||!await db.user.findUnique({where:{id:userId},select:{id:true}}))throw new SpecialistError('AI usage requires an accountable user',400);
 await db.$transaction(async tx=>{
  await tx.$executeRawUnsafe("SELECT pg_advisory_xact_lock(hashtext('iassetspro:industrial-ai-budget'))");
  const now=new Date(),today=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate())),month=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
  const where={entityType:'industrial_ai_usage',action:cap};
  const [day,monthly]=await Promise.all([tx.auditLog.count({where:{...where,createdAt:{gte:today}}}),tx.auditLog.count({where:{...where,createdAt:{gte:month}}})]);
  if(day>=profile.dailyLimit||monthly>=profile.monthlyLimit)throw new SpecialistError('Configured AI request budget reached',429);
  await tx.auditLog.create({data:{entityType:'industrial_ai_usage',entityId:actor?.assetId||'system',action:cap,userId,plantId:actor?.plantId||null,newValues:JSON.stringify({provider:profile.provider,model:profile.model})}});
 });
}
export async function runSpecialist(cap:Capability,messages:Message[],options:Parameters<typeof geminiPayload>[1]={},actor?:{userId:string;plantId?:string|null;assetId?:string},expectedProfile?:SpecialistProfile){
 const {legacy,profiles}=await getSpecialistConfig(),profile=profiles[cap];
 if(expectedProfile&&JSON.stringify(profile)!==JSON.stringify(expectedProfile))throw new SpecialistError('AI profile changed; refresh before submitting the request',409);
 if(profile.provider==='disabled'||profile.provider==='legacy')throw new SpecialistError('Configure and enable this specialist capability first',400);
 await reserveSpecialist(cap,profile,actor);
 try{return await callSpecialist(profile,resolveProviderKey(profile.provider,legacy,!!options.image),messages,options);}
 catch(e){
  // Only general text is allowed to fail over; never send private image/PDF,
  // grounded research or potentially billed image requests to another vendor.
  const fallback=profiles.fallback;
  if(cap!=='intelligence'||options.source||options.image||options.ground||!(e instanceof SpecialistError)||!shouldFallback(e.status)||fallback.provider==='disabled'||fallback.provider===profile.provider)throw e;
  await reserveSpecialist('fallback',fallback,actor);
  return callSpecialist(fallback,resolveProviderKey(fallback.provider,legacy),messages,options);
 }
}
