'use client';
import {useState} from 'react';
import {api} from '@/lib/api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Checkbox} from '@/components/ui/checkbox';
import {Label} from '@/components/ui/label';
import {nameplateFields,nameplateLabels,type NameplateCandidate,type NameplateField} from '@/lib/ai/nameplate-candidates';
export function NameplateDraftPanel({plantId,onApply}:{plantId:string;onApply:(values:Partial<Record<NameplateField,string>>)=>void}){
 const [file,setFile]=useState<File|null>(null);
 const [authorized,setAuthorized]=useState(false);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<{provider:string;model:string;candidates:NameplateCandidate}|null>(null);
 const [selected,setSelected]=useState<NameplateField[]>([]);
 const [error,setError]=useState('');
 const analyze=async()=>{
  if(!file||!plantId||!authorized||busy)return;
  setBusy(true);setError('');setResult(null);setSelected([]);
  try{
   const form=new FormData();form.append('plantId',plantId);form.append('file',file);form.append('authorized','true');
   const response=await api.post<{provider:string;model:string;candidates:NameplateCandidate}>('/api/assets/identify-nameplate',form,{headers:{'x-plant-id':plantId},timeout:120000});
   if(!response.success||!response.data)throw Error(response.error||'Unable to read nameplate');
   setResult(response.data);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);setAuthorized(false);}
 };
 return <details className="min-w-0 rounded-lg border p-3" data-testid="nameplate-draft-panel">
  <summary className="cursor-pointer text-sm font-semibold">Identify from a machine photograph / nameplate</summary>
  <div className="mt-3 space-y-3 text-xs">
   <p className="text-muted-foreground">Use a clear authorized nameplate photograph or a machine photograph. Only explicitly observed values are offered. Select individual fields after comparison with the actual plate. The asset tag, installation location, maintenance limits and all other details remain manually controlled.</p>
   {!plantId&&<p className="font-medium">Select the installation plant below before analyzing a photograph.</p>}
   <div className="space-y-1"><Label htmlFor="create-nameplate-file">Machine photograph (8 MB maximum)</Label><Input id="create-nameplate-file" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);setAuthorized(false);setResult(null);setSelected([]);}}/></div>
   <label className="flex items-start gap-2"><Checkbox checked={authorized} disabled={busy} onCheckedChange={v=>setAuthorized(v===true)}/><span>I have permission to transmit this exact photo to the configured vision provider. This may consume paid quota.</span></label>
   <Button type="button" size="sm" disabled={!plantId||!file||!authorized||busy} onClick={()=>void analyze()}>{busy?'Analyzing…':'Read nameplate'}</Button>
   {error&&<p role="alert" className="text-destructive">{error}</p>}
   {result&&<div className="space-y-2 rounded border p-3">
    <p className="font-medium">Unverified AI observations · {result.provider} / {result.model}</p>
    {nameplateFields.map(field=>{const item=result.candidates[field];return <label key={field} className="flex items-start gap-2 rounded border p-2">
     <Checkbox disabled={!item} checked={selected.includes(field)} onCheckedChange={checked=>setSelected(old=>checked===true?[...new Set([...old,field])]:old.filter(x=>x!==field))}/>
     <span className="min-w-0 break-words"><strong>{nameplateLabels[field]}:</strong> {item?.value||'Not readable / unknown'}{item&&<span className="block text-muted-foreground">{item.observation}</span>}</span>
    </label>;})}
    <p className="text-muted-foreground">Select only independently checked values. Applying them fills the editable form; it does not create or approve a machine.</p>
    <Button type="button" size="sm" disabled={!selected.length} onClick={()=>{const values:Partial<Record<NameplateField,string>>={};for(const field of selected){const item=result.candidates[field];if(item)values[field]=item.value;}onApply(values);setResult(null);setSelected([]);}}>Apply selected values to draft</Button>
   </div>}
  </div>
 </details>;
}
