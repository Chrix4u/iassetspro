'use client';
import {useCallback,useEffect,useId,useState} from 'react';
import {api} from '@/lib/api';
import {useAuthStore} from '@/stores/authStore';
import {AsyncSearchableSelect} from '@/components/ui/searchable-select';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {toast} from 'sonner';
type Machine={id:string;name:string;assetTag:string;plantId:string;plant?:{name:string};status:string;location?:string|null;criticality?:string};
type Plant={id:string;name:string;isActive?:boolean};
export function RepairMachinePicker({value,onChange}:{value:string;onChange:(id:string)=>void}){
 const {isAdmin}=useAuthStore();
 const fieldId=useId();
 const [open,setOpen]=useState(false),[plants,setPlants]=useState<Plant[]>([]),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [form,setForm]=useState({name:'',assetTag:'',plantId:'',location:''});
 const [error,setError]=useState(''),[lookupError,setLookupError]=useState('');
 useEffect(()=>{if(!open)return;let live=true;api.get<Plant[]>('/api/plants').then(r=>{if(!live)return;if(!r.success||!Array.isArray(r.data)){setError('Unable to load plants');return;}const active=r.data.filter(p=>p.isActive!==false);setPlants(active);if(active.length===1)setForm(f=>({...f,plantId:active[0].id}));});return()=>{live=false;};},[open]);
 const fetchOptions=useCallback(async(query:string)=>{
  const res=await api.get<Machine[]>('/api/repairs/machines?'+new URLSearchParams({search:query.trim()}));
  if(!res.success||!Array.isArray(res.data)){setLookupError(res.error||'Unable to load machines');return [];}
  setLookupError('');
  const rows=[...res.data];
  if(!query.trim()&&value&&!rows.some(m=>m.id===value)){
   const selected=await api.get<Machine[]>('/api/repairs/machines?'+new URLSearchParams({id:value}));if(selected.success&&Array.isArray(selected.data))rows.unshift(...selected.data);
  }
  return rows.map(m=>({value:m.id,label:m.name+' ['+m.assetTag+']'+(m.plant?' · '+m.plant.name:''),badge:m.status}));
 },[value,revision]);
 async function register(){
  setError('');if(!form.name.trim()||!form.assetTag.trim()||!form.plantId){setError('Machine name, code and plant are required.');return;}
  setBusy(true);
  try{const r=await api.post<Machine>('/api/repairs/machines',form);if(!r.success||!r.data){setError(r.error||'Unable to register machine');return;}onChange(r.data.id);setRevision(n=>n+1);setOpen(false);setForm({name:'',assetTag:'',plantId:'',location:''});toast.success('Machine registered');}catch{setError('Unable to register machine');}finally{setBusy(false);}
 }
 return <div className="space-y-2">
  <Label>Registered machine</Label>
  <AsyncSearchableSelect value={value} onValueChange={onChange} fetchOptions={fetchOptions} deps={[revision,value]} placeholder="Select registered machine..." searchPlaceholder="Search machine name or code..." emptyMessage="No machines found."/>
  {lookupError&&<p role="alert" className="text-sm text-destructive">{lookupError} <Button type="button" variant="ghost" size="sm" onClick={()=>setRevision(n=>n+1)}>Retry</Button></p>}
  {isAdmin()&&<Button type="button" size="sm" variant="outline" onClick={()=>{setOpen(v=>!v);setError('');}}>{open?'Cancel registration':'Register machine'}</Button>}
  {isAdmin()&&open&&<div className="rounded-lg border bg-muted/20 p-3 space-y-3">
   <p className="text-sm font-medium">Basic machine registration</p><p className="text-xs text-muted-foreground">No technical hierarchy, parts or PM setup required.</p>
   <div className="space-y-1"><Label htmlFor={fieldId+'-name'}>Machine name *</Label><Input id={fieldId+'-name'} value={form.name} maxLength={160} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></div>
   <div className="space-y-1"><Label htmlFor={fieldId+'-code'}>Machine code *</Label><Input id={fieldId+'-code'} value={form.assetTag} maxLength={64} onChange={e=>setForm(f=>({...f,assetTag:e.target.value}))}/></div>
   <div className="space-y-1"><Label htmlFor={fieldId+'-plant'}>Plant *</Label><select id={fieldId+'-plant'} className="w-full rounded-md border bg-background p-2 text-sm" value={form.plantId} onChange={e=>setForm(f=>({...f,plantId:e.target.value}))}><option value="">Select plant</option>{plants.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
   <div className="space-y-1"><Label htmlFor={fieldId+'-location'}>Location (optional)</Label><Input id={fieldId+'-location'} maxLength={200} value={form.location} onChange={e=>setForm(f=>({...f,location:e.target.value}))}/></div>
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
   <Button type="button" disabled={busy} onClick={register}>{busy?'Registering...':'Save machine'}</Button>
  </div>}
 </div>;
}
