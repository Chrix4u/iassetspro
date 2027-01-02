'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import type { ModuleRenewalIntent } from '@/lib/module-renewal-request';
import type { ModuleRenewalSummary } from '@/lib/module-renewal-store';
import type { Module } from '@/types';
import { getModuleLicenseDisplay } from '@/lib/module-license-display';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';

const endpoint='/api/modules/renewals';

export function ModuleRenewalPanel({modules}:{modules:Module[]}) {
  const [history,setHistory]=useState<ModuleRenewalSummary[]>([]);
  const [ready,setReady]=useState(false);
  const [historyError,setHistoryError]=useState('');
  const [selected,setSelected]=useState<string[]>([]);
  const [months,setMonths]=useState(12);
  const [review,setReview]=useState<ModuleRenewalIntent|null>(null);
  const [cancellation,setCancellation]=useState<ModuleRenewalSummary|null>(null);
  const [submitting,setSubmitting]=useState(false);
  const [error,setError]=useState('');
  const inFlight=useRef(false);
  const enabled=modules.some(m=>m.renewalRequestsEnabled);
  const load=useCallback(async()=>{
    setReady(false);setHistoryError('');
    try{
      const res=await api.get<ModuleRenewalSummary[]>(endpoint);
      if(!res.success||res.offlineCached||!Array.isArray(res.data))throw new Error('unavailable');
      setHistory(res.data);setReady(true);
    }catch{setHistoryError('Renewal requests could not be verified. Retry before submitting.');}
  },[]);
  useEffect(()=>{if(enabled)void load();},[enabled,load]);
  if(!enabled)return null;
  const pending=new Set(history.filter(r=>r.status==='pending'||r.status==='checkout_pending').flatMap(r=>r.items.map(i=>i.moduleId)));
  const eligible=modules.filter(m=>m.renewalEligible);
  const available=eligible.filter(m=>!pending.has(m.id));
  const chosen=available.filter(m=>selected.includes(m.id));
  function openReview(ids:string[]){
    if(!ready||!ids.length||inFlight.current)return;
    setError('');
    setReview({moduleIds:[...ids].sort(),months,requestId:crypto.randomUUID()});
  }
  async function submit(){
    if(!review||inFlight.current)return;
    inFlight.current=true;setSubmitting(true);setError('');
    try{
      const res=await api.post<ModuleRenewalSummary>(endpoint,review);
      if(!res.success||res.offlineQueued||res.data?.id!==review.requestId){
        setError(res.error||'Request not confirmed. Retry the same request or close and refresh history.');return;
      }
      toast.success('Renewal request recorded. Awaiting Lightworld Super Admin review.');
      setReview(null);setSelected([]);await load();
    }catch{setError('Request not confirmed. Retry the same request.');}
    finally{inFlight.current=false;setSubmitting(false);}
  }
  async function cancel(){
    if(!cancellation||inFlight.current)return;
    inFlight.current=true;setSubmitting(true);setError('');
    try{
      const result=await api.patch<ModuleRenewalSummary>(endpoint,{action:'cancel',requestId:cancellation.id});
      if(!result.success||result.offlineQueued||result.data?.id!==cancellation.id||result.data.status!=='cancelled') {setError(result.error||'Cancellation not confirmed. Refresh requests.');return;}
      toast.success('Renewal request cancelled');setCancellation(null);await load();
    }catch{setError('Cancellation not confirmed. Refresh requests.');}
    finally{inFlight.current=false;setSubmitting(false);}
  }
  return <Card className="border shadow-sm">
    <CardContent className="p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-base font-semibold">Module renewals</h2><p className="text-sm text-muted-foreground">Select one or several modules. Lightworld Super Admin will review your request; no license changes or payments occur at submission.</p></div>
        <Button variant="outline" size="sm" onClick={()=>void load()} disabled={submitting}>Refresh requests</Button>
      </div>
      {historyError&&<p role="alert" className="text-sm text-destructive">{historyError}</p>}
      {!ready&&!historyError&&<p role="status" className="text-sm text-muted-foreground">Checking existing requests…</p>}
      <div className="flex flex-wrap justify-between gap-3 items-center">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={available.length>0&&chosen.length===available.length} disabled={!ready||!available.length} onChange={e=>setSelected(e.target.checked?available.map(m=>m.id):[])} /> Select all eligible
        </label>
        <span className="text-sm text-muted-foreground">{chosen.length} selected</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
        {eligible.length===0&&<p className="text-sm text-muted-foreground">No currently assigned dated modules are eligible for renewal.</p>}
        {eligible.map(m=><div key={m.id} className="flex flex-wrap gap-2 items-center justify-between rounded-md border p-3">
          <label className="flex min-w-0 flex-1 gap-2 items-start text-sm">
            <input type="checkbox" aria-label={'Select '+m.name+' for renewal'} checked={chosen.some(x=>x.id===m.id)} disabled={!ready||pending.has(m.id)} onChange={e=>setSelected(old=>e.target.checked?[...old,m.id]:old.filter(x=>x!==m.id))} />
            <span className="min-w-0 break-words"><strong>{m.name}</strong><br/><small className="text-muted-foreground">{getModuleLicenseDisplay(m).expiry}</small></span>
          </label>
          {pending.has(m.id)?<span className="text-xs text-amber-700 dark:text-amber-400">Pending review</span>:<Button variant="outline" size="sm" disabled={!ready} onClick={()=>openReview([m.id])}>Renew</Button>}
        </div>)}
      </div>
      <div className="flex flex-wrap gap-3 items-end">
        <div className="space-y-1"><Label htmlFor="module-renewal-months">Requested term</Label><select id="module-renewal-months" className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={months} onChange={e=>setMonths(Number(e.target.value))}>
          <option value={1}>1 month</option><option value={3}>3 months</option><option value={6}>6 months</option><option value={12}>12 months</option>
        </select></div>
        <Button disabled={!ready||!chosen.length} onClick={()=>openReview(chosen.map(m=>m.id))}>Request renewal ({chosen.length})</Button>
      </div>
      {history.length>0&&<div className="space-y-2"><h3 className="text-sm font-semibold">Renewal request history</h3>{history.map(r=><div key={r.id} className="rounded-md border p-3 text-sm flex flex-wrap justify-between gap-2">
        <span><strong>{r.items.map(i=>modules.find(m=>m.id===i.moduleId)?.name||i.code).join(', ')}</strong><br/><small className="text-muted-foreground">{r.months} month(s) · {new Date(r.createdAt).toLocaleDateString()} · Ref {r.id}</small></span><div className="flex items-start gap-2 flex-wrap"><span className="capitalize">{r.status==='pending'?'Pending Lightworld review':r.status==='checkout_pending'?'Payment pending — not yet renewed':r.status}</span>{r.status==='pending'&&<Button variant="outline" size="sm" disabled={!ready||submitting} onClick={()=>{setError('');setCancellation(r);}}>Cancel request</Button>}</div>
      </div>)}</div>}
      <Dialog open={review!==null} onOpenChange={open=>{if(!open&&!inFlight.current){setReview(null);setError('');void load();}}}>
        {review&&<DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Review renewal request</DialogTitle><DialogDescription>{review.months} month(s) requested. Prices and approval are confirmed separately by Lightworld Technologies.</DialogDescription></DialogHeader>
          <ul className="space-y-2 text-sm">{review.moduleIds.map(id=>{const m=modules.find(row=>row.id===id);return <li key={id} className="rounded-md border p-2"><strong>{m?.name||id}</strong><br/><span className="text-muted-foreground">Current expiry: {m?getModuleLicenseDisplay(m).expiry:'Unavailable'}</span></li>;})}</ul>
          {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter><Button variant="outline" disabled={submitting} onClick={()=>{setReview(null);setError('');void load();}}>Cancel / refresh</Button><Button onClick={()=>void submit()} disabled={submitting}>{submitting?'Submitting…':'Submit request'}</Button></DialogFooter>
        </DialogContent>}
      </Dialog>
      <Dialog open={cancellation!==null} onOpenChange={open=>{if(!open&&!inFlight.current){setCancellation(null);setError('');void load();}}}>
        {cancellation&&<DialogContent>
          <DialogHeader><DialogTitle>Cancel renewal request?</DialogTitle><DialogDescription>This withdraws the pending manual renewal only. Existing module licenses and their expiry dates do not change.</DialogDescription></DialogHeader>
          {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter><Button variant="outline" disabled={submitting} onClick={()=>{setCancellation(null);setError('');void load();}}>Keep request</Button><Button variant="destructive" disabled={submitting} onClick={()=>void cancel()}>{submitting?'Cancelling…':'Cancel renewal request'}</Button></DialogFooter>
        </DialogContent>}
      </Dialog>
    </CardContent>
  </Card>;
}
