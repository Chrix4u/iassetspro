'use client';

import { useEffect,useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { useNavigationStore } from '@/stores/navigationStore';

type Review={summary:{total:number;identityRecorded:number;hasPrimaryLocation:number;hasParts:number;hasApprovedPrivateModel:number};rows:{id:string;name:string;assetTag:string;identityRecorded:boolean;hasPrimaryLocation:boolean;hasParts:boolean;hasApprovedPrivateModel:boolean}[];total:number;page:number;pageSize:number};
export function AssetSetupReview(){
  const {navigate}=useNavigationStore();
  const [open,setOpen]=useState(false),[filter,setFilter]=useState('identity'),[page,setPage]=useState(1),[revision,setRevision]=useState(0);
  const [data,setData]=useState<Review|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);
  useEffect(()=>{
    if(!open)return;
    let cancelled=false;setLoading(true);setError('');setData(null);
    api.get<Review>('/api/assets/setup-review?filter='+filter+'&page='+page).then(r=>{
      if(cancelled)return;
      if(r.success&&r.data)setData(r.data);else setError(r.error||'Unable to load setup review');
    }).catch(()=>{if(!cancelled)setError('Unable to load setup review');}).finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;};
  },[open,filter,page,revision]);
  return <section className="rounded-xl border bg-card p-3 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Asset setup review</h2><p className="text-xs text-muted-foreground">Find incomplete nameplate, primary installation location, part hierarchy and optional private CAD records across your authorized plants.</p></div><Button variant="outline" size="sm" onClick={()=>setOpen(v=>!v)}>{open?'Hide setup review':'Review asset setup'}</Button></div>
    {open&&<>
      <p className="text-xs text-muted-foreground">Recorded identity is not verified identity. Missing CAD does not block ordinary maintenance. This is a configuration review, not physical commissioning certification. Includes active parent and child assets.</p>
      <div className="flex flex-wrap items-center gap-2"><label className="text-xs" htmlFor="asset-setup-filter">Review</label><select id="asset-setup-filter" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}} className="rounded-md border bg-background px-2 py-1.5 text-sm"><option value="identity">Missing identity</option><option value="location">Missing primary location</option><option value="parts">No operational parts</option><option value="cad">No approved private model (optional)</option><option value="all">All active assets</option></select><Button size="sm" variant="outline" disabled={loading} onClick={()=>setRevision(v=>v+1)}>Refresh</Button></div>
      {loading&&<p role="status" className="text-xs">Checking asset records…</p>}
      {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
      {data&&<>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">{[{label:'Active assets',n:data.summary.total},{label:'Identity recorded',n:data.summary.identityRecorded},{label:'Primary location assigned',n:data.summary.hasPrimaryLocation},{label:'Operational parts',n:data.summary.hasParts},{label:'Approved private models',n:data.summary.hasApprovedPrivateModel}].map(x=><div key={x.label} className="rounded border p-2"><div className="text-lg font-semibold">{x.n}</div><div className="text-xs text-muted-foreground">{x.label}</div></div>)}</div>
        <div className="max-h-80 overflow-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="p-2">Asset</th><th className="p-2">Identity</th><th className="p-2">Location</th><th className="p-2">Parts</th><th className="p-2">Private model</th><th className="p-2">Action</th></tr></thead><tbody>{data.rows.map(r=><tr key={r.id} className="border-b"><td className="p-2">{r.name}<div className="text-xs text-muted-foreground">{r.assetTag}</div></td><td className="p-2">{r.identityRecorded?'Recorded':'Incomplete'}</td><td className="p-2">{r.hasPrimaryLocation?'Assigned':'Needs setup'}</td><td className="p-2">{r.hasParts?'Registered':'Not registered'}</td><td className="p-2">{r.hasApprovedPrivateModel?'Approved visualization':'Not available'}</td><td className="p-2"><Button size="sm" variant="outline" onClick={()=>navigate('asset-detail',{id:r.id})}>Open asset</Button></td></tr>)}</tbody></table></div>
        {data.total===0&&<p className="text-xs">No matching assets in this scope.</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs"><span>{data.total} matching assets</span><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Previous</Button><span>Page {page}</span><Button size="sm" variant="outline" disabled={page*data.pageSize>=data.total} onClick={()=>setPage(p=>p+1)}>Next</Button></div>
      </>}
    </>}
  </section>;
}
