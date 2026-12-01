'use client';
import {useEffect,useRef,useState} from 'react';
import {api} from '@/lib/api';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Checkbox} from '@/components/ui/checkbox';
import {useAuthStore} from '@/stores/authStore';
type Proposal={previewId:string;expiresAt:string;existingCount:number;nodes:Array<{ref:string;parentRef:string;name:string;componentType:string;description:string;code:string;parentLabel:string}>};
export function HierarchyRefinementPanel({assetId,onComplete}:{assetId:string;onComplete:()=>void}){
 const {isAdmin,hasPermission}=useAuthStore();
 const allowed=isAdmin()||hasPermission('digital_twin.manage')||(hasPermission('assets.hierarchy')&&(hasPermission('assets.create')||hasPermission('assemblies.create')));
 const [name,setName]=useState(''),[authorized,setAuthorized]=useState(false),[reviewed,setReviewed]=useState(false);
 const [proposal,setProposal]=useState<Proposal|null>(null),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState<'preview'|'commit'|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const pending=useRef(false),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 if(!allowed)return null;
 const endpoint='/api/assets/'+encodeURIComponent(assetId)+'/hierarchy-refinement';
 const clear=()=>{setProposal(null);setSelected([]);setReviewed(false);setError('');setNotice('');};
 const preview=async()=>{
  if(pending.current||!authorized||!name.trim())return;
  pending.current=true;setBusy('preview');clear();
  try{
   const response=await api.post<Proposal>(endpoint,{action:'preview',publicMachineName:name.trim(),authorized:true},{timeout:150000});
   if(!active.current)return;
   if(!response.success||!response.data)throw Error(response.error||'Could not generate a hierarchy proposal');
   setProposal(response.data);setSelected([]);setNotice(response.data.nodes.length?'Review the proposed additions. Nothing has been imported.':'No missing items proposed. Existing machine is unchanged.');
  }catch(e){if(active.current)setError(e instanceof Error?e.message:'Hierarchy proposal failed');}
  finally{pending.current=false;if(active.current){setBusy(null);setAuthorized(false);}}
 };
 const select=(ref:string,value:boolean)=>{
  if(!proposal)return;
  setReviewed(false);
  setSelected(old=>{
   const next=new Set(old);
   if(value){let node=proposal.nodes.find(n=>n.ref===ref);while(node){next.add(node.ref);node=proposal.nodes.find(n=>n.ref===node!.parentRef);}}
   else{next.delete(ref);for(const node of proposal.nodes)if(node.parentRef.startsWith('N')&&!next.has(node.parentRef))next.delete(node.ref);}
   return [...next];
  });
 };
 const commit=async()=>{
  if(pending.current||!proposal||!reviewed||!selected.length)return;
  pending.current=true;setBusy('commit');setError('');setNotice('');
  try{
   const response=await api.post<{createdCount:number}>(endpoint,{action:'commit',previewId:proposal.previewId,selection:selected,confirmReviewed:true},{timeout:45000});
   if(!response.success||!response.data)throw Error(response.error||'Could not import the selected additions');
   if(!active.current)return;
   setProposal(null);setSelected([]);setReviewed(false);setNotice(response.data.createdCount+' uncommissioned hierarchy additions saved. Existing machine and component records preserved.');
   onComplete();
  }catch(e){if(active.current)setError(e instanceof Error?e.message:'Hierarchy import failed');}
  finally{pending.current=false;if(active.current)setBusy(null);}
 };
 return <details className="min-w-0 rounded-lg border p-3" data-testid="hierarchy-refinement">
  <summary className="cursor-pointer text-sm font-semibold">Regenerate / refine technical hierarchy with AI</summary>
  <div className="mt-3 space-y-3">
   <p className="text-xs text-muted-foreground">Review missing assemblies, subassemblies and parts for this existing machine. This workflow adds selected uncommissioned registry records only; it does not replace the asset, recode or remove existing components, create inventory, change PM schedules or certify geometry.</p>
   <div className="space-y-1"><Label htmlFor="refinement-public-machine">Public machine type or model</Label><Input id="refinement-public-machine" placeholder="Industrial textile stenter machine" maxLength={180} value={name} disabled={!!busy} onChange={e=>{setName(e.target.value);setAuthorized(false);clear();}}/></div>
   <label className="flex items-start gap-2 text-xs"><Checkbox checked={authorized} disabled={!!busy} onCheckedChange={v=>setAuthorized(v===true)}/><span>I authorize sending this public machine description and existing hierarchy names/types (not internal codes) to the configured intelligence provider. Use only public or authorized data suitable for that provider's terms. The request consumes AI quota and may incur charges.</span></label>
   <Button type="button" size="sm" disabled={!!busy||!authorized||!name.trim()} onClick={()=>void preview()}>{busy==='preview'?'Generating proposal…':proposal?'Regenerate proposal':'Generate refinement proposal'}</Button>
   {error&&<p role="alert" className="text-sm text-destructive break-words">{error}</p>}
   {notice&&<p role="status" className="text-sm text-muted-foreground">{notice}</p>}
   {proposal&&proposal.nodes.length>0&&<div className="space-y-2 rounded-md border p-2">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><strong>{proposal.existingCount} existing nodes retained · {selected.length}/{proposal.nodes.length} proposed additions selected</strong><Button size="sm" type="button" variant="outline" disabled={!!busy} onClick={()=>{setSelected(proposal.nodes.map(n=>n.ref));setReviewed(false);}}>Select all additions</Button><Button size="sm" type="button" variant="outline" disabled={!!busy} onClick={()=>{setSelected([]);setReviewed(false);}}>Clear selection</Button></div>
    {proposal.nodes.map(n=><label key={n.ref} className="flex min-w-0 items-start gap-2 rounded border p-2"><Checkbox checked={selected.includes(n.ref)} disabled={!!busy} onCheckedChange={v=>select(n.ref,v===true)}/><span className="min-w-0 flex-1 text-xs [overflow-wrap:anywhere]"><strong className="text-sm">{n.name}</strong> · {n.componentType}<span className="block text-muted-foreground">Under: {n.parentLabel} · New code: {n.code}</span><span className="block">{n.description}</span></span></label>)}
    <label className="flex items-start gap-2 text-xs"><Checkbox checked={reviewed} disabled={!!busy||!selected.length} onCheckedChange={v=>setReviewed(v===true)}/><span>I reviewed these additions and understand they remain unverified until engineering commissioning. Keep all existing records.</span></label>
    <div className="flex flex-wrap gap-2"><Button type="button" size="sm" disabled={!!busy||!reviewed||!selected.length} onClick={()=>void commit()}>{busy==='commit'?'Saving…':'Import selected additions'}</Button><Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={clear}>Discard proposal</Button></div>
   </div>}
  </div>
 </details>;
}
