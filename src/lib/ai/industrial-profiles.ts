/** Independent capability routing. This JSON contains model choices, never credentials. */
export const capabilities=['intelligence','vision','research','documents','image','economyImage','fallback'] as const;
export type Capability=typeof capabilities[number];
export type SpecialistProvider='disabled'|'legacy'|'gemini'|'openai'|'zai-api'|'anthropic'|'groq'|'openrouter'|'cerebras';
export type SpecialistProfile={provider:SpecialistProvider;model:string;dailyLimit:number;monthlyLimit:number};
export type SpecialistProfiles=Record<Capability,SpecialistProfile>;
export const capabilityLabels:Record<Capability,string>={
 intelligence:'General intelligence',vision:'Machine vision / nameplate',research:'Grounded engineering research',documents:'Technical manual / PDF analysis',
 image:'Premium illustration',economyImage:'Economical illustration',fallback:'Text fallback (explicitly authorized)',
};
const textProviders=['legacy','gemini','openai','zai-api','anthropic','groq','openrouter','cerebras','disabled'] as const;
export const capabilityProviders:Record<Capability,readonly SpecialistProvider[]>={
 intelligence:textProviders,vision:['disabled','gemini','openai'],research:['disabled','legacy','gemini','zai-api'],
 documents:['disabled','gemini'],image:['legacy','gemini','openai','zai-api','disabled'],
 economyImage:['disabled','gemini','openai','zai-api'],fallback:['disabled','gemini','openai','zai-api','anthropic','groq','openrouter','cerebras'],
};
export const suggestedModels:Partial<Record<SpecialistProvider,Partial<Record<Capability,string[]>>>>={
 gemini:{intelligence:['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.1-pro-preview','gemini-2.5-flash-lite'],vision:['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.1-pro-preview','gemini-2.5-flash-lite'],documents:['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.1-pro-preview','gemini-2.5-flash-lite'],research:['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-3.1-pro-preview','gemini-2.5-flash-lite'],
 image:['gemini-3-pro-image','gemini-nano-banana-2.1','gemini-3.1-flash-image'],economyImage:['gemini-nano-banana-2.1','gemini-3.1-flash-image'],fallback:['gemini-3.5-flash-lite']},
 openai:{intelligence:['gpt-4.1','gpt-4o'],vision:['gpt-4.1','gpt-4o'],image:['gpt-image-2.6-sunburst','gpt-image-2.5-sunburst','gpt-image-2','gpt-image-1.5'],economyImage:['gpt-image-2.6-flare','gpt-image-2.5-flare','gpt-image-1-mini'],fallback:['gpt-4.1-mini']},
 'zai-api':{intelligence:['glm-5.3'],research:['search-prime'],image:['glm-image'],economyImage:['glm-image'],fallback:['glm-5.3']},
 anthropic:{intelligence:['claude-sonnet-4-6'],fallback:['claude-sonnet-4-6']},
};
/** Select documented free-tier text examples only when listed by the account. Listing is not inference entitlement. */
export const geminiFreeTextPreference=['gemini-3.5-flash-lite','gemini-3.1-flash-lite','gemini-2.5-flash-lite'] as const;
export function chooseGeminiFreeTextModel(models:readonly {id:string}[]):string|null{
 const listed=new Set(models.map(m=>m.id));return geminiFreeTextPreference.find(id=>listed.has(id))||null;
}
/** Account-listed candidates, not proof of modality, quota or inference entitlement. */
export function geminiCatalogueCandidates(cap:Capability,models:readonly {id:string}[]):string[]{
 const isImage=cap==='image'||cap==='economyImage';
 return [...new Set(models.map(m=>m.id))].filter(id=>/^gemini-[A-Za-z0-9.-]+$/.test(id)&&(isImage?/(image|banana)/i.test(id):!/(image|banana|audio|tts|live|robotics|omni|transcribe|embedding|computer-use)/i.test(id)));
}
/** Advanced preset is explicitly opt-in and never guesses a model or selects a fallback. */
export function stageGeminiAdvanced(current:SpecialistProfiles,models:readonly {id:string}[]):SpecialistProfiles|null{
 const text=new Set(geminiCatalogueCandidates('intelligence',models)),images=new Set(geminiCatalogueCandidates('image',models));
 const textModel=['gemini-3.5-flash','gemini-3.1-pro-preview',...geminiFreeTextPreference].find(id=>text.has(id));
 if(!textModel)return null;
 const next={...current};
 for(const cap of ['intelligence','vision','documents','research'] as const)next[cap]={...current[cap],provider:'gemini',model:textModel};
 for(const cap of ['image','economyImage'] as const){const model=(suggestedModels.gemini?.[cap]||[]).find(id=>images.has(id));next[cap]={...current[cap],provider:model?'gemini':'disabled',model:model||''};}
 next.fallback={...current.fallback,provider:'disabled',model:''};return next;
}
export const credentialNames:Partial<Record<SpecialistProvider,string>>={
 gemini:'IASSETSPRO_GEMINI_API_KEY',openai:'IASSETSPRO_OPENAI_API_KEY','zai-api':'IASSETSPRO_ZAI_API_KEY',
 anthropic:'IASSETSPRO_ANTHROPIC_API_KEY',groq:'IASSETSPRO_GROQ_API_KEY',openrouter:'IASSETSPRO_OPENROUTER_API_KEY',cerebras:'IASSETSPRO_CEREBRAS_API_KEY',
};
export function defaultProfiles():SpecialistProfiles{
 return Object.fromEntries(capabilities.map(cap=>[cap,{provider:['intelligence','image','research'].includes(cap)?'legacy':'disabled',model:'',dailyLimit:cap.includes('mage')?10:30,monthlyLimit:cap.includes('mage')?100:300}])) as SpecialistProfiles;
}
const modelId=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/;
export function validateProfiles(raw:unknown):SpecialistProfiles{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Expected specialist capability configuration');
 const obj=raw as Record<string,unknown>,defaults=defaultProfiles();
 if(Object.keys(obj).some(key=>!capabilities.includes(key as Capability)))throw Error('Unknown AI capability');
 for(const cap of capabilities){
  const value=obj[cap];
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Missing '+cap+' configuration');
  const p=value as Record<string,unknown>;
  if(Object.keys(p).some(k=>!['provider','model','dailyLimit','monthlyLimit'].includes(k)))throw Error('Unsupported profile field');
  const provider=p.provider as SpecialistProvider;
  if(!capabilityProviders[cap].includes(provider))throw Error('Provider cannot perform '+cap);
  const model=typeof p.model==='string'?p.model.trim():'';
  if(!['disabled','legacy'].includes(provider)&&(!modelId.test(model)||model.includes('..')))throw Error('Enter a valid provider model ID');
  if(provider==='gemini'&&!['disabled','legacy'].includes(provider)&&!/^gemini-[A-Za-z0-9.-]+$/.test(model))throw Error('Enter a native Gemini model ID');
  if(cap==='research'&&provider==='zai-api'&&model!=='search-prime')throw Error('Z.ai research requires search-prime');
  if(!Number.isSafeInteger(p.dailyLimit)||!Number.isSafeInteger(p.monthlyLimit)||Number(p.dailyLimit)<1||Number(p.dailyLimit)>500||Number(p.monthlyLimit)<Number(p.dailyLimit)||Number(p.monthlyLimit)>5000)throw Error('Use daily 1–500 and monthly daily-limit–5000');
  defaults[cap]={provider,model:['disabled','legacy'].includes(provider)?'':model,dailyLimit:Number(p.dailyLimit),monthlyLimit:Number(p.monthlyLimit)};
 }
 return defaults;
}
export function readProfiles(settings:unknown):SpecialistProfiles{
 try{const parsed=typeof settings==='string'?JSON.parse(settings):settings;
  return parsed?.industrialAIProfiles?validateProfiles(parsed.industrialAIProfiles):defaultProfiles();
 }catch{return defaultProfiles();}
}
export function providerKey(provider:SpecialistProvider,legacy?:{provider:string;llmApiKey:string;imageApiKey?:string}|null,image=false){
 const name=credentialNames[provider];
 const configured=name?process.env[name]?.trim():'';
 const key=configured||(legacy?.provider===provider?(image?legacy.imageApiKey||legacy.llmApiKey:legacy.llmApiKey):'')||'';
 return key.startsWith('****')?'':key;
}
export function shouldFallback(status:number|null){return status===429||status===502||status===503||status===504||status===null;}
