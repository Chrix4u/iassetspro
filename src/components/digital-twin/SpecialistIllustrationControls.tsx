'use client';
import {useEffect,useState} from 'react';
import type {IllustrationReadiness} from '@/lib/digital-twin/illustration-readiness';
import {api} from '@/lib/api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Checkbox} from '@/components/ui/checkbox';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
type Readiness={image:IllustrationReadiness;economyImage:IllustrationReadiness;vision:IllustrationReadiness;entitlementVerified:false};
export function SpecialistIllustrationControls({assetId,componentId,visualType,onGenerated,onLegacyGenerate,legacyBusy,legacyLabel}:{assetId:string;componentId:string|null;visualType:string;onGenerated:()=>Promise<void>;onLegacyGenerate:()=>Promise<void>;legacyBusy:boolean;legacyLabel:string}){
 const [resolution,setResolution]=useState('1K');
 const [ratio,setRatio]=useState('4:3');
 const [view,setView]=useState('perspective');
 const [economy,setEconomy]=useState(false);
 const [file,setFile]=useState<File|null>(null);
 const [authorized,setAuthorized]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const [readiness,setReadiness]=useState<Readiness|null>(null);
 const [statusError,setStatusError]=useState('');
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  let active=true;setReadiness(null);setStatusError('');setAuthorized(false);setResolution('1K');setFile(null);
  void api.get<Readiness>('/api/component-visuals/specialist?status=1&assetId='+encodeURIComponent(assetId),{cache:'no-store'}).then(result=>{
   if(!active)return;
   if(!result.success||!result.data){setStatusError(result.error||'Unable to check image configuration');return;}
   setReadiness(result.data);setEconomy(result.data.image.state!=='configured'&&result.data.economyImage.state==='configured');
  }).catch(()=>{if(active)setStatusError('Unable to check image configuration');});
  return()=>{active=false;};
 },[assetId,revision]);
 const selected=readiness?.[economy?'economyImage':'image'];
 const canGenerate=selected?.state==='configured'&&selected.resolutions.includes(resolution as '1K'|'2K'|'4K')&&(!file||selected.referenceSupported);
 const statusLabel=(profile:IllustrationReadiness)=>profile.state==='configured'?profile.provider+' · '+profile.model+' (configured; entitlement unverified)':profile.state==='missing-credential'?'Credential missing or unavailable':profile.state==='legacy'?'Legacy image route':'Disabled';
 const generate=async()=>{
  if(busy||!authorized||!canGenerate||!selected)return;
  setBusy(true);setError('');setMessage('');
  try{
   const form=new FormData();
   for(const [key,value] of Object.entries({assetId,componentId:componentId||'',visualType,resolution,aspectRatio:ratio,view,economy:String(economy),authorized:'true',expectedProvider:selected.provider,expectedModel:selected.model}))form.append(key,value);
   if(file)form.append('reference',file);
   const result=await api.post<{cameraData?:string}>('/api/component-visuals/specialist',form,{timeout:180000});
   if(!result.success)throw Error(result.error||'Unable to generate reference illustration');
   let actual='';try{const meta=JSON.parse(result.data?.cameraData||'{}');if(meta.width&&meta.height)actual=' Actual output: '+meta.width+' × '+meta.height+' pixels.';}catch{}
   setMessage('Illustration ready.'+actual+' AI-generated reference art, not certified geometry.');
   await onGenerated();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);setAuthorized(false);}
 };
 return <details className="min-w-0 rounded-lg border p-3 text-xs" data-testid="specialist-illustration-controls">
  <summary className="cursor-pointer font-semibold">Advanced industrial illustration · {selected?.state==='configured'?'provider configured':readiness?'check image configuration':statusError?'status unavailable':'checking configuration'}</summary>
  <div className="mt-3 space-y-3">
   {statusError&&<p role="alert" className="text-destructive">{statusError}</p>}
   {!readiness&&!statusError&&<p role="status">Checking saved image profiles…</p>}
   {readiness&&<div className="grid gap-1 rounded-md border p-2" data-testid="illustration-provider-readiness"><p><strong>Premium:</strong> {statusLabel(readiness.image)}</p><p><strong>Economical:</strong> {statusLabel(readiness.economyImage)}</p><p><strong>Vision:</strong> {statusLabel(readiness.vision)}</p><p className="text-muted-foreground">Configuration check only. No generation or billing check was requested. Text and vision access do not prove image entitlement.</p>{readiness.image.state==='disabled'&&readiness.economyImage.state==='disabled'&&<p className="text-muted-foreground">Image generation is disabled in AI Configuration. Use Diagram, Hierarchy 3D, or authorized uploaded references without image-provider charges.</p>}</div>}
   <Button type="button" size="sm" variant="outline" disabled={busy||legacyBusy} onClick={()=>setRevision(r=>r+1)}>Refresh image configuration</Button>
   {readiness?.image.state==='legacy'&&<Button type="button" size="sm" variant="outline" disabled={busy||legacyBusy} onClick={()=>void onLegacyGenerate()}>{legacyBusy?'Generating…':legacyLabel}</Button>}
   {readiness&&(readiness.image.state==='configured'||readiness.economyImage.state==='configured')&&<>
   <p className="text-muted-foreground">Choose an enabled image profile. Reuse an authorized reference photo for other views. Exact geometry and multi-view consistency still need engineering review. Identical intact prior requests reuse the stored image.</p>
   <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
    <div className="space-y-1"><Label htmlFor="specialist-image-resolution">Resolution</Label><Select value={resolution} disabled={busy} onValueChange={v=>{setResolution(v);setAuthorized(false);}}><SelectTrigger id="specialist-image-resolution"><SelectValue/></SelectTrigger><SelectContent>{(selected?.resolutions||['1K']).map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="specialist-image-ratio">Aspect ratio</Label><Select value={ratio} disabled={busy} onValueChange={v=>{setRatio(v);setAuthorized(false);}}><SelectTrigger id="specialist-image-ratio"><SelectValue/></SelectTrigger><SelectContent>{['1:1','4:3','16:9'].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="specialist-image-view">View</Label><Select value={view} disabled={busy} onValueChange={v=>{setView(v);setAuthorized(false);}}><SelectTrigger id="specialist-image-view"><SelectValue/></SelectTrigger><SelectContent>{['perspective','front','rear','left','right','top','cutaway'].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="specialist-image-profile">Image profile</Label><Select value={economy?'economy':'premium'} disabled={busy} onValueChange={v=>{setEconomy(v==='economy');setAuthorized(false);setResolution('1K');setFile(null);}}><SelectTrigger id="specialist-image-profile"><SelectValue/></SelectTrigger><SelectContent>{readiness.image.state==='configured'&&<SelectItem value="premium">Premium</SelectItem>}{readiness.economyImage.state==='configured'&&<SelectItem value="economy">Economical</SelectItem>}</SelectContent></Select></div>
   </div>
   {selected?.referenceSupported&&<div className="space-y-1"><Label htmlFor="specialist-image-reference">Optional authorized reference photo (8 MB)</Label><Input id="specialist-image-reference" type="file" disabled={busy} accept="image/png,image/jpeg,image/webp" onChange={e=>{setFile(e.target.files?.[0]||null);setAuthorized(false);}}/></div>}
   <label className="flex items-start gap-2"><Checkbox checked={authorized} disabled={busy} onCheckedChange={v=>setAuthorized(v===true)}/><span>I authorize the configured image provider to process the machine description, direct child names and selected reference. Use only public or authorized inputs. A new image from {selected?.provider} · {selected?.model} may consume paid quota; no automatic second-provider retry.</span></label>
   <Button type="button" size="sm" disabled={busy||!authorized||!canGenerate} onClick={()=>void generate()}>{busy?'Generating…':'Generate specialist illustration'}</Button></>}
   {error&&<p role="alert" className="text-destructive">{error}</p>}
   {message&&<p role="status">{message}</p>}
  </div>
 </details>;
}
