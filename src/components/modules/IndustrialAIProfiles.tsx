'use client';
import { showConfirm } from '@/components/shared/AppDialogProvider';
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {ProviderCredentialsPanel} from './ProviderCredentialsPanel';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Badge} from '@/components/ui/badge';
import {Card,CardContent,CardHeader,CardTitle} from '@/components/ui/card';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {capabilities,capabilityLabels,capabilityProviders,credentialNames,suggestedModels,chooseGeminiFreeTextModel,geminiCatalogueCandidates,stageGeminiAdvanced,type SpecialistProfiles,type SpecialistProfile,type SpecialistProvider,type Capability} from '@/lib/ai/industrial-profiles';
type Snapshot={profiles:SpecialistProfiles;credentials:Record<string,boolean>;revision:string|null;usage:{cap:Capability;daily:number;monthly:number}[]};
const endpoint='/api/ai/config/specialists';
export function IndustrialAIProfiles({onGeminiModels}:{onGeminiModels?:(models:{id:string;name:string}[])=>void}){
 const [data,setData]=useState<Snapshot|null>(null);
 const [draft,setDraft]=useState<SpecialistProfiles|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const [dirty,setDirty]=useState(false);
 const [discovered,setDiscovered]=useState<{id:string;name:string}[]>([]);
 const refreshCredentials=async()=>{try{const res=await api.get<Snapshot>(endpoint);if(res.success&&res.data)setData(old=>old?{...old,credentials:res.data!.credentials}:old);}catch{}};
 const load=async()=>{setBusy(true);setError('');try{const res=await api.get<Snapshot>(endpoint);if(!res.success||!res.data)throw Error(res.error||'Unable to load specialist configuration');setData(res.data);setDraft(res.data.profiles);setDirty(false);}catch(e){setError((e as Error).message);}finally{setBusy(false);}};
 useEffect(()=>{void load();},[]);
 const update=(cap:Capability,change:Partial<SpecialistProfile>)=>{
  setDraft(old=>old?{...old,[cap]:{...old[cap],...change}}:old);setDirty(true);setMessage('');
 };
 const recommended=async()=>{
  if(!draft||busy)return;
  const next=stageGeminiAdvanced(draft,discovered);
  if(!next){setError('First check your Gemini key and list models. No supported account-listed text candidate is available for the advanced preset.');return;}
  if(!await showConfirm({title:'Stage advanced Gemini configuration?',description:'This can stage grounded search and listed image models that may require billing. If you only want free-tier text, vision and PDF evaluation, cancel and use the free-tier setup instead. No fallback vendor is enabled and saving is a separate action.',confirmLabel:'Stage advanced choices',tone:'warning'}))return;
  setError('');setDraft(next);setDirty(true);
  setMessage('Account-listed advanced choices staged only. Unlisted image routes and all fallback routes are disabled. Verify each capability and pricing before saving; listing does not prove entitlement.');
 };
 const stageFree=()=>{
  if(!draft)return;
  const model=chooseGeminiFreeTextModel(discovered);
  if(!model){setError('First check your Gemini key and list models. No supported free-tier text model was returned. Review the account catalogue and Google pricing before selecting a model manually.');return;}
  setError('');
  const next={...draft};
  for(const cap of ['intelligence','vision','documents'] as const)next[cap]={provider:'gemini',model,dailyLimit:20,monthlyLimit:300};
  next.research={...draft.research,provider:'disabled',model:''};
  next.image={...draft.image,provider:'disabled',model:''};
  next.economyImage={...draft.economyImage,provider:'disabled',model:''};
  next.fallback={...draft.fallback,provider:'disabled',model:''};
  setDraft(next);setDirty(true);setMessage('Account-listed '+model+' staged for text, vision and PDF. Grounded search, generated images and fallback are disabled. Free-tier eligibility and quota must still be verified; Google may use free-tier inputs to improve its products. Use public/non-confidential inputs only.');
 };
 const save=async()=>{
  if(!data||!draft||busy)return;
  if(!await showConfirm({title:"Save AI specialist configuration?",description:'Enabled AI operations may consume the selected provider quota or incur charges. Request caps are not monetary spending caps.',confirmLabel:"Save configuration",tone:'warning'}))return;
  setBusy(true);setError('');setMessage('');
  try{const res=await api.post<Snapshot>(endpoint,{action:'save',revision:data.revision,profiles:draft});if(!res.success||!res.data)throw Error(res.error||'Unable to save');setData(res.data);setDraft(res.data.profiles);setDirty(false);setMessage('Specialist configuration saved. Test each enabled capability before operational use.');}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 const test=async(cap:Capability)=>{
  if(dirty||busy)return;
  if(!await showConfirm({title:"Test AI provider?",description:'This consumes the configured request quota and may incur charges. Only a synthetic test prompt will be sent.',confirmLabel:"Run test",tone:'warning'}))return;
  setBusy(true);setError('');setMessage('');
  try{const res=await api.post<{provider:string;model:string;responseTime:number;mode:string}>(endpoint,{action:'test',capability:cap,confirmUsage:true},{timeout:120000});if(!res.success||!res.data)throw Error(res.error||'Connection test failed');setMessage(capabilityLabels[cap]+': '+res.data.model+' returned '+res.data.mode+' in '+res.data.responseTime+' ms.');const refreshed=await api.get<Snapshot>(endpoint);if(refreshed.success&&refreshed.data)setData(refreshed.data);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 };
 return <Card className="mb-6 max-w-[1200px]" data-testid="industrial-ai-specialist-profiles">
  <CardHeader><CardTitle className="text-base">Industrial AI specialist configuration</CardTitle><p className="text-sm text-muted-foreground">Independent models for reasoning, machine vision, research, manuals and premium/economical illustrations. Existing provider settings remain available through Legacy mode.</p></CardHeader>
  <CardContent className="space-y-4">
   <ProviderCredentialsPanel onChanged={()=>void refreshCredentials()} onModels={models=>{setDiscovered(models);onGeminiModels?.(models);}}/>
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
   {message&&<p role="status" className="text-sm text-muted-foreground">{message}</p>}
   {!draft||!data?<p className="text-sm text-muted-foreground">Loading specialist settings…</p>:<>
    <div className="flex flex-wrap gap-2"><Button size="sm" type="button" variant="outline" onClick={()=>void recommended()} disabled={busy}>Stage advanced Gemini configuration</Button><Button type="button" size="sm" variant="outline" disabled={busy} onClick={stageFree}>Stage free-tier Gemini setup</Button><Button size="sm" type="button" variant="outline" onClick={()=>void load()} disabled={busy}>Reload</Button></div>
    <p className="text-xs text-muted-foreground">Credentials are isolated by vendor. Save independent keys above, or use an existing same-provider key. Keys are never returned. Staging does not activate a vendor. The Gemini 2.5 Flash alias changes on December 1, 2026; use current account-listed models. <a href="https://aistudio.google.com/docs/pricing" target="_blank" rel="noopener noreferrer" className="underline">Google pricing</a> · <a href="https://aistudio.google.com/docs/deprecations" target="_blank" rel="noopener noreferrer" className="underline">Model lifecycle</a>.</p>
    <div className="grid gap-3 xl:grid-cols-2">
     {capabilities.map(cap=>{
      const p=draft[cap],available=!!data.credentials[p.provider],usage=data.usage.find(u=>u.cap===cap),models=p.provider==='gemini'&&discovered.length?geminiCatalogueCandidates(cap,discovered):(suggestedModels[p.provider]?.[cap]||[]);
      return <div key={cap} className="min-w-0 space-y-3 rounded-lg border p-3">
       <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{capabilityLabels[cap]}</strong><Badge variant="outline">{p.provider==='legacy'?'Existing configuration':p.provider==='disabled'?'Disabled':available?'Credential configured':'Credential missing'}</Badge></div>
       <div className="space-y-1"><Label htmlFor={'ai-provider-'+cap}>Provider</Label><Select value={p.provider} onValueChange={value=>{const provider=value as SpecialistProvider;update(cap,{provider,model:provider==='gemini'?(geminiCatalogueCandidates(cap,discovered)[0]||''):(suggestedModels[provider]?.[cap]?.[0]||'')});}}><SelectTrigger id={'ai-provider-'+cap}><SelectValue/></SelectTrigger><SelectContent>{capabilityProviders[cap].map(provider=><SelectItem key={provider} value={provider}>{provider}</SelectItem>)}</SelectContent></Select></div>
       {!['disabled','legacy'].includes(p.provider)&&<>
        <div className="space-y-1"><Label htmlFor={'ai-model-'+cap}>Model ID</Label><Input id={'ai-model-'+cap} value={p.model} onChange={e=>update(cap,{model:e.target.value})} maxLength={120}/>{p.provider==='gemini'&&<p className="text-xs text-muted-foreground">{discovered.length?'Account-listed candidates; check actual modality, quota and capability before use.':'Example model IDs only. Check Gemini key & list models for your actual catalogue.'}</p>}{models.length>0&&<div className="flex max-h-48 flex-wrap gap-1 overflow-y-auto">{models.map(model=><Button key={model} type="button" size="sm" variant={p.model===model?'secondary':'outline'} className="h-auto max-w-full whitespace-normal break-all py-1 text-xs" onClick={()=>update(cap,{model})}>{model}</Button>)}</div>}</div>
        <p className="break-all text-xs text-muted-foreground">{credentialNames[p.provider]}</p>{cap==='research'&&<p className="text-xs text-muted-foreground">Test research in the machine engineering-source workspace.</p>}
        <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><Label htmlFor={'ai-daily-'+cap}>Daily requests</Label><Input id={'ai-daily-'+cap} type="number" min={1} max={500} value={p.dailyLimit} onChange={e=>update(cap,{dailyLimit:Number(e.target.value)})}/></div><div className="space-y-1"><Label htmlFor={'ai-monthly-'+cap}>Monthly requests</Label><Input id={'ai-monthly-'+cap} type="number" min={1} max={5000} value={p.monthlyLimit} onChange={e=>update(cap,{monthlyLimit:Number(e.target.value)})}/></div></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">{usage?.daily||0}/{p.dailyLimit} today · {usage?.monthly||0}/{p.monthlyLimit} this month</span><Button type="button" size="sm" variant="outline" disabled={busy||dirty||!available||cap==='research'} onClick={()=>void test(cap)}>Test saved capability</Button></div>
       </>}
      </div>;
     })}
    </div>
    <p className="text-xs text-muted-foreground">Fallback applies to specialist general text on temporary provider errors only. Private image/PDF inputs, paid image requests and grounded research are never silently resent to a second vendor. Engineering-grade geometry remains the verified CAD workflow, not generative AI.</p>
    <Button type="button" disabled={busy||!dirty} onClick={()=>void save()}>{busy?'Working…':'Save specialist configuration'}</Button>
   </>}
  </CardContent>
 </Card>;
}
