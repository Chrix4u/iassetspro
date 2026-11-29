'use client';
import { showConfirm } from '@/components/shared/AppDialogProvider';
import {useEffect,useState} from 'react';
import {toast} from 'sonner';
import {api} from '@/lib/api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Badge} from '@/components/ui/badge';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
type Status={provider:string;source:'vault'|'environment'|'legacy'|'missing'|'unavailable';configured:boolean;updatedAt:string|null};
type Snapshot={ready:boolean;providers:Status[]};
type Model={id:string;name:string};
const endpoint='/api/ai/config/credentials';
const labels:Record<string,string>={gemini:'Google Gemini','zai-api':'Z.ai',openai:'OpenAI',anthropic:'Anthropic',groq:'Groq',openrouter:'OpenRouter',cerebras:'Cerebras'};
export function ProviderCredentialsPanel({onChanged,onModels}:{onChanged:()=>void;onModels:(models:Model[])=>void}){
 const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
 const [provider,setProvider]=useState('gemini');
 const [key,setKey]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const [models,setModels]=useState<Model[]>([]);
 const [partial,setPartial]=useState(false);
 const [operation,setOperation]=useState<'save'|'models'|null>(null);
 const load=async()=>{
  try{const res=await api.get<Snapshot>(endpoint);if(!res.success||!res.data)throw Error(res.error||'Unable to load credential status');setSnapshot(res.data);}catch(e){setError((e as Error).message);}
 };
 useEffect(()=>{void load();},[]);
 const status=snapshot?.providers.find(x=>x.provider===provider);
 const save=async()=>{
  if(!status||!key||busy||!snapshot?.ready)return;
  if(!await showConfirm({title:"Save provider key?",description:'Save or replace only the selected provider credential. This will not switch active models or enable paid features.',confirmLabel:"Save key",tone:'default'}))return;
  setBusy(true);setOperation('save');setError('');setMessage('');
  try{
   const res=await api.post<Snapshot>(endpoint,{action:'save',provider,key,confirm:true,expectedSource:status.source,expectedUpdatedAt:status.updatedAt});
   if(!res.success||!res.data)throw Error(res.error||'Unable to save provider credential');
   setSnapshot(res.data);setKey('');
   const notice=labels[provider]+' API key saved successfully. Provider access is not yet verified.';
   setMessage(notice);toast.success(notice);
   onChanged();setModels([]);onModels([]);
  }catch(e){const notice=(e as Error).message;setError(notice);toast.error(notice);}finally{setBusy(false);setOperation(null);}
 };
 const discover=async()=>{
  if(busy||!snapshot?.providers.find(x=>x.provider==='gemini')?.configured)return;
  setBusy(true);setOperation('models');setError('');setMessage('');setModels([]);setPartial(false);onModels([]);
  try{
   const res=await api.post<{models:Model[];partial:boolean;note:string}>(endpoint,{action:'models',provider:'gemini',confirm:true},{timeout:25000});
   if(!res.success||!res.data)throw Error(res.error||'Unable to list Gemini models');
   setModels(res.data.models);setPartial(res.data.partial);onModels(res.data.models);setMessage('Gemini connection verified for model listing. '+res.data.note);toast.success('Gemini connection verified for model listing');
  }catch(e){const notice=(e as Error).message;setError(notice);toast.error(notice);}finally{setBusy(false);setOperation(null);}
 };
 return <section className="min-w-0 space-y-3 rounded-lg border p-4" data-testid="provider-credentials-panel">
  <h3 className="text-sm font-semibold">Provider API keys</h3>
  <p className="text-xs text-muted-foreground">Store separate provider credentials here without replacing the current Z.ai configuration. Keys are write-only, encrypted at rest, and never returned to the browser. Saving a key does not activate a model or generate billable content.</p>
  {error&&<div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
  {message&&<div role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300">{message}</div>}
  {snapshot&&<>
   {!snapshot.ready&&<p className="text-xs text-destructive">The credential vault is not ready. Existing configured providers remain available; contact the server administrator.</p>}
   <div className="flex flex-wrap gap-2">{snapshot.providers.map(item=><Badge key={item.provider} variant="outline">{labels[item.provider]||item.provider}: {item.configured?'Configured':item.source==='unavailable'?'Unavailable':'Not configured'}</Badge>)}</div>
   <div className="grid gap-2 sm:grid-cols-2">
    <div className="space-y-1"><Label htmlFor="credential-provider">Provider</Label><Select value={provider} disabled={busy} onValueChange={v=>{setProvider(v);setKey('');setMessage('');setError('');}}><SelectTrigger id="credential-provider"><SelectValue/></SelectTrigger><SelectContent>{snapshot.providers.map(p=><SelectItem key={p.provider} value={p.provider}>{labels[p.provider]||p.provider}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="provider-api-key">New API key</Label><Input id="provider-api-key" type="password" autoComplete="new-password" spellCheck={false} value={key} maxLength={4096} placeholder={status?.configured?'Enter a new key to replace':'Enter your API key'} disabled={busy||!snapshot.ready||status?.source==='environment'||status?.source==='unavailable'} onChange={e=>setKey(e.target.value)}/></div>
   </div>
   <p className="text-xs text-muted-foreground">{status?.source==='environment'?'This key is controlled by the server environment and cannot be replaced here.':status?.source==='vault'?'An independent encrypted key is stored; this does not verify provider access.':status?.source==='legacy'?'Using the existing same-provider configuration until you store an independent key.':'No independent key is stored for this provider.'}</p>
   {status?.source==='vault'&&status.updatedAt&&<p className="text-xs text-muted-foreground">Last saved: {new Date(status.updatedAt).toLocaleString()}</p>}
   <div className="flex flex-wrap gap-2">
    <Button size="sm" type="button" disabled={busy||!snapshot.ready||key.length<12||status?.source==='environment'||status?.source==='unavailable'} onClick={()=>void save()}>{operation==='save'?'Saving…':'Save provider key'}</Button>
    <Button size="sm" type="button" variant="outline" disabled={busy||!snapshot.providers.find(x=>x.provider==='gemini')?.configured} onClick={()=>void discover()}>{operation==='models'?'Checking Gemini…':'Check Gemini key & list models'}</Button>
   </div>
   {models.length>0&&<div className="space-y-2 rounded border p-3"><p className="text-xs font-medium">Gemini models returned by your account ({models.length}{partial?', first page':''})</p><div className="max-h-48 space-y-1 overflow-auto">{models.map(m=><p key={m.id} className="break-all text-xs">{m.name} · {m.id}</p>)}</div><p className="text-xs text-muted-foreground">Listed models may still require billing. No image generation or customer input was sent.</p></div>}
  </>}
 </section>;
}
