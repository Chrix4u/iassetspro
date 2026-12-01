'use client';
import {useState} from 'react';
import {api} from '@/lib/api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Checkbox} from '@/components/ui/checkbox';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
export function SpecialistIllustrationControls({assetId,componentId,visualType,onGenerated}:{assetId:string;componentId:string|null;visualType:string;onGenerated:()=>Promise<void>}){
 const [resolution,setResolution]=useState('2K');
 const [ratio,setRatio]=useState('4:3');
 const [view,setView]=useState('perspective');
 const [economy,setEconomy]=useState(false);
 const [file,setFile]=useState<File|null>(null);
 const [authorized,setAuthorized]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [message,setMessage]=useState('');
 const generate=async()=>{
  if(busy||!authorized)return;
  setBusy(true);setError('');setMessage('');
  try{
   const form=new FormData();
   for(const [key,value] of Object.entries({assetId,componentId:componentId||'',visualType,resolution,aspectRatio:ratio,view,economy:String(economy),authorized:'true'}))form.append(key,value);
   if(file)form.append('reference',file);
   const result=await api.post<{cameraData?:string}>('/api/component-visuals/specialist',form,{timeout:180000});
   if(!result.success)throw Error(result.error||'Unable to generate reference illustration');
   let actual='';try{const meta=JSON.parse(result.data?.cameraData||'{}');if(meta.width&&meta.height)actual=' Actual output: '+meta.width+' × '+meta.height+' pixels.';}catch{}
   setMessage('Illustration ready.'+actual+' AI-generated reference art, not certified geometry.');
   await onGenerated();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);setAuthorized(false);}
 };
 return <details className="min-w-0 rounded-lg border p-3 text-xs" data-testid="specialist-illustration-controls">
  <summary className="cursor-pointer font-semibold">Advanced industrial illustration · native AI</summary>
  <div className="mt-3 space-y-3">
   <p className="text-muted-foreground">Choose premium or economical specialist AI in Settings. Reuse the same authorized reference photo for additional views; exact geometry and multi-view consistency still need engineering review. Identical intact prior requests reuse the stored image.</p>
   <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
    <div className="space-y-1"><Label htmlFor="specialist-image-resolution">Resolution</Label><Select value={resolution} onValueChange={v=>{setResolution(v);setAuthorized(false);}}><SelectTrigger id="specialist-image-resolution"><SelectValue/></SelectTrigger><SelectContent>{['1K','2K','4K'].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="specialist-image-ratio">Aspect ratio</Label><Select value={ratio} onValueChange={v=>{setRatio(v);setAuthorized(false);}}><SelectTrigger id="specialist-image-ratio"><SelectValue/></SelectTrigger><SelectContent>{['1:1','4:3','16:9'].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
    <div className="space-y-1"><Label htmlFor="specialist-image-view">View</Label><Select value={view} onValueChange={v=>{setView(v);setAuthorized(false);}}><SelectTrigger id="specialist-image-view"><SelectValue/></SelectTrigger><SelectContent>{['perspective','front','rear','left','right','top','cutaway'].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
    <label className="flex items-center gap-2"><Checkbox checked={economy} onCheckedChange={v=>{setEconomy(v===true);setAuthorized(false);}}/>Use economical image profile</label>
   </div>
   <div className="space-y-1"><Label htmlFor="specialist-image-reference">Optional authorized reference photo (8 MB)</Label><Input id="specialist-image-reference" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{setFile(e.target.files?.[0]||null);setAuthorized(false);}}/></div>
   <label className="flex items-start gap-2"><Checkbox checked={authorized} onCheckedChange={v=>setAuthorized(v===true)}/><span>I authorize the configured image provider to process the machine description, direct child names and selected reference. Use only public or authorized inputs. A new image may consume paid quota; no automatic second-provider retry.</span></label>
   <Button type="button" size="sm" disabled={busy||!authorized} onClick={()=>void generate()}>{busy?'Generating…':'Generate specialist illustration'}</Button>
   {error&&<p role="alert" className="text-destructive">{error}</p>}
   {message&&<p role="status">{message}</p>}
  </div>
 </details>;
}
