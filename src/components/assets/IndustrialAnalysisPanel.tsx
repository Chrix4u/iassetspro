'use client';
import {useState} from 'react';
import {api} from '@/lib/api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Checkbox} from '@/components/ui/checkbox';
import {Label} from '@/components/ui/label';
export function IndustrialAnalysisPanel({assetId}:{assetId:string}){
 const [cap,setCap]=useState<'vision'|'documents'>('vision');
 const [file,setFile]=useState<File|null>(null);
 const [authorized,setAuthorized]=useState(false);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<{provider:string;model:string;text:string}|null>(null);
 const [error,setError]=useState('');
 const submit=async()=>{
  if(!file||!authorized||busy)return;
  setBusy(true);setError('');setResult(null);
  try{
   const form=new FormData();form.append('file',file);form.append('capability',cap);form.append('authorized','true');
   const res=await api.post<{provider:string;model:string;text:string}>('/api/assets/'+encodeURIComponent(assetId)+'/industrial-analysis',form,{timeout:120000});
   if(!res.success||!res.data)throw Error(res.error||'Unable to analyze source');
   setResult(res.data);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);setAuthorized(false);}
 };
 return <section className="min-w-0 space-y-2 rounded-lg border p-3" data-testid="industrial-analysis">
  <h3 className="text-sm font-semibold">AI nameplate, photo and manual analysis</h3>
  <div className="flex flex-wrap gap-2">{(['vision','documents'] as const).map(c=><Button key={c} type="button" size="sm" disabled={busy} variant={cap===c?'default':'outline'} onClick={()=>{setCap(c);setFile(null);setAuthorized(false);setResult(null);}}>{c==='vision'?'Machine photo / nameplate':'Manual PDF'}</Button>)}</div>
  <Label htmlFor="industrial-analysis-file">Source file (maximum 8 MB)</Label>
  <Input key={cap} id="industrial-analysis-file" type="file" accept={cap==='vision'?'image/png,image/jpeg,image/webp':'application/pdf'} disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);setAuthorized(false);setResult(null);}}/>
  <label className="flex items-start gap-2 text-xs"><Checkbox checked={authorized} disabled={busy} onCheckedChange={v=>setAuthorized(v===true)}/><span>I have permission to transmit this exact photo or manual to the configured specialist AI provider, and understand that the request may consume paid quota. Do not submit restricted files without authorization.</span></label>
  <Button type="button" size="sm" disabled={busy||!file||!authorized} onClick={()=>void submit()}>{busy?'Analyzing…':'Analyze source'}</Button>
  {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
  {result&&<div className="space-y-2 rounded border p-3 text-xs"><strong>Unverified review notes · {result.provider} / {result.model}</strong><p className="whitespace-pre-wrap break-words">{result.text}</p><p className="text-muted-foreground">Compare with the original nameplate/manual before entering verified data. No asset or maintenance records have been changed.</p><Button type="button" size="sm" variant="outline" onClick={()=>void navigator.clipboard.writeText(result.text)}>Copy review notes</Button></div>}
 </section>;
}
