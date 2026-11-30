'use client';
import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Checkbox} from '@/components/ui/checkbox';
import {initialDraftSelection,type DraftPreview,type DraftSelection} from '@/lib/assets/machine-draft-preview';
export function MachineDraftReview({preview,busy,onBack,onCommit,error}:{preview:DraftPreview;busy:boolean;onBack:()=>void;onCommit:(selection:DraftSelection)=>void;error:string}){
 const [selection,setSelection]=useState(()=>initialDraftSelection(preview.machine));
 const original=initialDraftSelection(preview.machine),changed=JSON.stringify(selection.assemblies)!==JSON.stringify(original.assemblies);
 const rename=(ai:number,ci:number|null,pi:number|null,value:string)=>setSelection(old=>({...old,assemblies:old.assemblies.map(a=>a.index!==ai?a:ci===null?{...a,name:value}:{...a,components:a.components.map(c=>c.index!==ci?c:pi===null?{...c,name:value}:{...c,parts:c.parts.map(p=>p.index===pi?{...p,name:value}:p)})})}));
 const remove=(ai:number,ci:number|null,pi:number|null)=>setSelection(old=>({...old,assemblies:ci===null?old.assemblies.filter(a=>a.index!==ai):old.assemblies.map(a=>a.index!==ai?a:{...a,components:pi===null?a.components.filter(c=>c.index!==ci):a.components.map(c=>c.index!==ci?c:{...c,parts:c.parts.filter(p=>p.index!==pi)})})}));
 const refs=(values:number[]|undefined)=>values?.length?<span className="text-xs text-muted-foreground">Candidate sources {values.map(n=>'#'+n).join(', ')} · not verified</span>:<span className="text-xs text-muted-foreground">AI suggestion · no linked source</span>;
 const valid=selection.assemblies.length>0&&selection.assemblies.every(a=>a.name.trim()&&a.components.length>0&&a.components.every(c=>c.name.trim()&&c.parts.every(p=>p.name.trim())));
 return <div className="space-y-3 min-w-0" data-testid="machine-draft-review">
  <h2 className="text-lg font-semibold">Review proposed technical hierarchy</h2>
  <p className="text-sm text-muted-foreground">No machine or stock records have been created. Rename or remove items, then import the reviewed draft. This is not certified OEM data. Proposal expires {new Date(preview.expiresAt).toLocaleTimeString()}.</p>
  <div className="rounded border p-3 space-y-2"><p className="text-sm">{preview.machine.manufacturer||'Unknown manufacturer'} · {preview.machine.model||'Unknown model'}</p><p className="text-xs">{preview.research.note}</p>{preview.research.candidates.map((s,i)=><div key={s.url} className="text-xs break-words"><a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">#{i+1} {s.title}</a><p className="text-muted-foreground">{s.host} · {s.kind}</p></div>)}</div>
  <fieldset disabled={busy} className="space-y-2"><div className="max-h-[45vh] overflow-y-auto space-y-3 pr-1">
  {selection.assemblies.map(a=><section key={a.index} className="rounded border p-2 space-y-2"><div className="flex gap-2 items-center"><Input aria-label={'Assembly '+(a.index+1)} maxLength={200} value={a.name} onChange={e=>rename(a.index,null,null,e.target.value)}/><Button type="button" variant="ghost" size="sm" onClick={()=>remove(a.index,null,null)}>Remove</Button></div>{refs(a.name===preview.machine.subsystems[a.index].name?preview.machine.subsystems[a.index].sourceRefs:[])}
    {a.components.map(c=><div key={c.index} className="ml-2 border-l pl-2 space-y-1"><div className="flex gap-2 items-center"><Input aria-label={'Component '+(a.index+1)+'.'+(c.index+1)} maxLength={200} value={c.name} onChange={e=>rename(a.index,c.index,null,e.target.value)}/><Button type="button" variant="ghost" size="sm" onClick={()=>remove(a.index,c.index,null)}>Remove</Button></div>{refs(c.name===preview.machine.subsystems[a.index].components[c.index].name?preview.machine.subsystems[a.index].components[c.index].sourceRefs:[])}
      {c.parts.map(p=><div key={p.index} className="ml-2 border-l pl-2"><div className="flex gap-2 items-center"><Input aria-label={'Part '+(a.index+1)+'.'+(c.index+1)+'.'+(p.index+1)} maxLength={200} value={p.name} onChange={e=>rename(a.index,c.index,p.index,e.target.value)}/><Button type="button" variant="ghost" size="sm" onClick={()=>remove(a.index,c.index,p.index)}>Remove</Button></div>{refs(p.name===preview.machine.subsystems[a.index].components[c.index].spareParts[p.index].name?preview.machine.subsystems[a.index].components[c.index].spareParts[p.index].sourceRefs:[])}</div>)}
    </div>)}</section>)}</div><Button type="button" variant="outline" size="sm" onClick={()=>setSelection(original)}>Restore proposed hierarchy</Button>
  <label className="flex items-start gap-2 text-sm"><Checkbox checked={!changed&&selection.includePm} disabled={changed||busy} onCheckedChange={v=>setSelection(old=>({...old,includePm:v===true}))}/><span>Include {preview.machine.pmTemplates.length} inactive PM proposals{changed?' (excluded after hierarchy edits; regenerate PM after review)':''}</span></label></fieldset>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  <div className="flex flex-col-reverse sm:flex-row justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onBack}>Back</Button><Button type="button" disabled={busy||!valid} onClick={()=>onCommit(selection)}>{busy?'Importing reviewed draft…':'Import reviewed draft'}</Button></div>
 </div>;
}
