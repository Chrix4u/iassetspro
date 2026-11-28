'use client';

import { showConfirm } from '@/components/shared/AppDialogProvider';
import {useEffect,useState} from 'react';
import {api} from '@/lib/api';
import {IndustrialAnalysisPanel} from './IndustrialAnalysisPanel';
import {EngineeringSourceWorkspace} from './EngineeringSourceWorkspace';
import {useAuthStore} from '@/stores/authStore';
import {Button} from '@/components/ui/button';
import {Badge} from '@/components/ui/badge';
import {Card,CardContent,CardDescription,CardHeader,CardTitle} from '@/components/ui/card';
import {Checkbox} from '@/components/ui/checkbox';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '@/components/ui/select';
import {ExternalLink,RefreshCcw,ShieldCheck} from 'lucide-react';
import {visualRoutes,visualRouteLabels,evidenceScopes,evidenceScopeLabels,publicEngineeringSearches,canSubmitEvidence,
  type EvidenceReviewResponse,type VisualRoute,type EvidenceScope} from '@/lib/assets/machine-engineering-evidence';

type OpenSetupTab=(tab:'hierarchy'|'components'|'visual-explorer')=>void;
function EvidenceWorkspace({assetId,onOpenSetupTab}:{assetId:string;onOpenSetupTab?:OpenSetupTab}){
  const endpoint='/api/assets/'+encodeURIComponent(assetId)+'/engineering-evidence';
  const [data,setData]=useState<EvidenceReviewResponse|null>(null);
  const [version,setVersion]=useState(0);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [route,setRoute]=useState<VisualRoute>('photo-2d');
  const [selected,setSelected]=useState<string[]>([]);
  const [scopes,setScopes]=useState<EvidenceScope[]>(['identity','visuals']);
  const [reference,setReference]=useState('');
  const [limitations,setLimitations]=useState('');
  const [reviewNote,setReviewNote]=useState('');
  const [attested,setAttested]=useState(false);
  useEffect(()=>{
    let cancelled=false;
    setLoading(true);setError('');
    api.get<EvidenceReviewResponse>(endpoint).then(res=>{
      if(cancelled)return;
      if(res.success&&res.data)setData(res.data);
      else{setData(null);setError(res.error||'Unable to load engineering evidence');}
    }).catch(()=>{if(!cancelled){setData(null);setError('Unable to load engineering evidence');}}).finally(()=>{if(!cancelled)setLoading(false);});
    return()=>{cancelled=true;};
  },[endpoint,version]);
  const act=async(action:'submit'|'approve'|'reject'|'revoke')=>{
    if(!data||busy||loading)return;
    setBusy(true);setError('');
    try{
      const res=await api.post(endpoint,action==='submit'?
        {action,expectedEventId:data.latestEventId,route,evidenceIds:selected,scopes,reference,limitations}:
        {action,expectedEventId:data.latestEventId,note:reviewNote,attested});
      if(!res.success){setError(res.error||'Unable to save review');return;}
      setReviewNote('');setAttested(false);
      if(action==='submit'){setSelected([]);setReference('');setLimitations('');}
      setVersion(x=>x+1);
    }catch{setError('Unable to save review');}finally{setBusy(false);}
  };
  const current=data?.record;
  const choices=data?.options.filter(option=>option.route===route)||[];
  const search=data?publicEngineeringSearches(data.asset.manufacturer,data.asset.model):[];
  return <Card className="min-w-0 gap-3 border shadow-sm" data-testid="machine-engineering-evidence">
    <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 px-4 pb-0 sm:px-6">
      <div className="min-w-0 space-y-1">
        <CardTitle className="flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4 shrink-0"/>Smart machine onboarding & engineering review</CardTitle>
        <CardDescription className="text-xs leading-relaxed">Choose the best available source, document witnessed evidence and obtain independent review. CAD is optional for ordinary maintenance.</CardDescription>
      </div>
      <Button type="button" size="sm" variant="outline" disabled={loading||busy} onClick={()=>setVersion(x=>x+1)}><RefreshCcw className="mr-1 h-3.5 w-3.5"/>Refresh evidence</Button>
    </CardHeader>
    <CardContent className="min-w-0 space-y-4 px-4 sm:px-6">
      {loading&&<p role="status" className="text-xs text-muted-foreground">Checking registered evidence…</p>}
      {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
      {!loading&&data&&<>
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold">1. Verify the actual nameplate</span>
            <Badge variant="outline">{data.asset.manufacturer&&data.asset.model&&data.asset.serialNumber?'Identity recorded':'Identity needed'}</Badge></div>
          <p className="break-words text-xs">{[data.asset.manufacturer,data.asset.model,data.asset.serialNumber].map(v=>v||'Not recorded').join(' · ')}</p>
          <p className="text-xs text-muted-foreground">Use Edit Asset to enter verified manufacturer, exact model and serial. Compare AI suggestions with the installed plate before saving.</p>
          <p className="text-xs font-medium">2. Find authorized manuals, drawings or CAD</p>
          {search.length?<div className="flex flex-wrap gap-2">{search.map(link=><a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded border px-2 py-1.5 text-xs hover:bg-muted"><ExternalLink className="h-3 w-3"/>{link.label}</a>)}</div>:
            <p className="text-xs text-muted-foreground">Record the manufacturer and model to enable source search.</p>}
          <p className="text-xs text-muted-foreground">These manual supplier-search links remain available if live discovery fails. Confirm licensing and exact revision; do not send proprietary files or serials to public search.</p>
          <IndustrialAnalysisPanel key={'analysis-'+assetId} assetId={assetId}/>
          <EngineeringSourceWorkspace key={assetId} assetId={assetId}/>
          <p className="text-xs font-medium">3. Register evidence under Visual Explorer</p>
          <p className="text-xs text-muted-foreground">Upload actual photos or authorized 2D drawings and link component hotspots, or upload and independently commission a private 3D scan/CAD model. Keep unavailable elevations and hidden parts in the limitations. Never expose inaccessible machinery just to obtain a photograph.</p>
          {onOpenSetupTab&&<div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={()=>onOpenSetupTab('hierarchy')}>Open hierarchy</Button><Button type="button" variant="outline" size="sm" onClick={()=>onOpenSetupTab('components')}>Open components</Button><Button type="button" variant="outline" size="sm" onClick={()=>onOpenSetupTab('visual-explorer')}>Open Visual Explorer</Button></div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">4. Engineering review</span>
          <Badge variant={data.status==='approved'?'secondary':'outline'}>{({none:'Not submitted',pending:'Awaiting independent review',approved:'Human attestation recorded',rejected:'Rejected',revoked:'Revoked',stale:'Evidence changed — review again'})[data.status]}</Badge>
        </div>
        {current&&<div className="space-y-2 rounded-lg border p-3 text-xs">
          <p className="font-medium">{visualRouteLabels[current.route]}</p>
          <p className="break-words text-muted-foreground">Revision: {current.revision}</p>
          <div className="space-y-1"><strong>Selected evidence records</strong>{current.evidenceIds.map(id=>{const option=data.options.find(x=>x.id===id);return <p className="break-words" key={id}>{option?.title||'Evidence unavailable or changed'} · {id}</p>;})}</div>
          <p className="break-words">Witnessed scope: {current.scopes.map(s=>evidenceScopeLabels[s]).join(' · ')}</p>
          <p className="whitespace-pre-wrap break-words"><strong>Evidence reference:</strong> {current.reference}</p>
          <p className="whitespace-pre-wrap break-words"><strong>Limitations:</strong> {current.limitations}</p>
          {current.reviewNote&&<p className="whitespace-pre-wrap break-words"><strong>Review:</strong> {current.reviewNote}</p>}
          {current.revocationReason&&<p className="whitespace-pre-wrap break-words"><strong>Revocation:</strong> {current.revocationReason}</p>}
        </div>}
        {canSubmitEvidence(data.status)&&<div className="space-y-3 rounded-lg border p-3">
          <div className="space-y-1">
            <Label htmlFor="machine-evidence-route">Visual evidence route</Label>
            <Select value={route} onValueChange={v=>{setRoute(v as VisualRoute);setSelected([]);}}>
              <SelectTrigger id="machine-evidence-route" className="w-full"><SelectValue/></SelectTrigger>
              <SelectContent>{visualRoutes.map(r=><SelectItem key={r} value={r}>{visualRouteLabels[r]}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium">Select registered evidence</p>
            {!choices.length&&<p className="text-xs text-muted-foreground">No eligible evidence for this route yet. Upload a protected photo or authorized 2D drawing with component markers, or commission an approved matching 3D revision first. You can still register the machine and perform applicable maintenance.</p>}
            {choices.map(option=><label key={option.id} className="flex items-start gap-2 rounded border p-2 text-xs">
              <Checkbox checked={selected.includes(option.id)} onCheckedChange={checked=>setSelected(old=>checked===true?(route==='photo-2d'?[...new Set([...old,option.id])].slice(0,12):[option.id]):old.filter(id=>id!==option.id))}/>
              <span className="min-w-0 break-words"><span className="font-medium">{option.title}</span><span className="block text-muted-foreground">{option.description}</span></span>
            </label>)}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {evidenceScopes.map(s=><label key={s} className="flex items-start gap-2 text-xs">
              <Checkbox checked={scopes.includes(s)} disabled={s==='identity'||s==='visuals'} onCheckedChange={v=>setScopes(old=>v===true?[...new Set([...old,s])]:old.filter(x=>x!==s))}/>
              <span>{evidenceScopeLabels[s]}</span>
            </label>)}
          </div>
          <p className="text-xs text-muted-foreground">Select additional scopes only if actually witnessed. Record the precise test, inspection, work-order or report references and results; the app does not certify them automatically.</p>
          <div className="space-y-1"><Label htmlFor="machine-evidence-reference">Source and witnessed record references</Label><Textarea id="machine-evidence-reference" value={reference} onChange={e=>setReference(e.target.value)} maxLength={2000} placeholder="Manual revision, license, drawing / photo IDs, witness date, role and test result"/></div>
          <div className="space-y-1"><Label htmlFor="machine-evidence-limitations">Coverage and limitations</Label><Textarea id="machine-evidence-limitations" value={limitations} onChange={e=>setLimitations(e.target.value)} maxLength={2000} placeholder="Unavailable CAD, inaccessible sides, hidden components, unresolved limits or untested workflows"/></div>
          <Button type="button" disabled={busy||!selected.length||reference.trim().length<12||limitations.trim().length<12} onClick={()=>void act('submit')}>Submit engineering evidence</Button>
        </div>}
        {['pending','approved','stale'].includes(data.status)&&<div className="space-y-3 rounded-lg border p-3">
          {data.status==='pending'&&!data.canReview&&<p className="text-xs text-muted-foreground">A different authorized engineer must review this submission.</p>}
          <div className="space-y-1"><Label htmlFor="machine-evidence-review-note">Review / revocation note</Label><Textarea id="machine-evidence-review-note" value={reviewNote} onChange={e=>setReviewNote(e.target.value)} maxLength={2000} placeholder="Document actual witnessed evidence, date, scope and reason"/></div>
          {data.canReview&&<label className="flex items-start gap-2 text-xs">
            <Checkbox checked={attested} onCheckedChange={v=>setAttested(v===true)}/>
            <span>I independently witnessed the stated scope, reviewed actual source and linked components, and accept only the documented coverage and limitations.</span>
          </label>}
          <div className="flex flex-wrap gap-2">
            {data.canReview&&<><Button type="button" disabled={busy||!attested||reviewNote.trim().length<12} onClick={()=>void act('approve')}>Record independent approval</Button>
              <Button type="button" variant="outline" disabled={busy||reviewNote.trim().length<12} onClick={()=>void act('reject')}>Reject submission</Button></>}
            <Button type="button" variant="outline" disabled={busy||reviewNote.trim().length<12} onClick={async()=>{if(await showConfirm({title:"Revoke engineering evidence?",description:'Historical evidence will be retained. This revision will no longer be approved.',confirmLabel:"Revoke revision",tone:'destructive'}))void act('revoke');}}>Revoke evidence revision</Button>
          </div>
        </div>}
        {data.history.length>0&&<details className="rounded-lg border p-3 text-xs"><summary className="cursor-pointer font-medium">Review history ({data.history.length} latest events)</summary><div className="mt-2 space-y-2">{data.history.map(event=><div key={event.id} className="border-t pt-2"><p className="font-medium capitalize">{event.action} · {event.actor}</p><p className="text-muted-foreground">{new Date(event.at).toLocaleString('en-GB')}</p><p className="break-words">{visualRouteLabels[event.record.route]} · {event.record.revision}</p><p className="whitespace-pre-wrap break-words">{event.record.revocationReason||event.record.reviewNote||event.record.reference}</p></div>)}</div></details>}
        <p className="text-[11px] leading-relaxed text-muted-foreground">An approval is a recorded human attestation of the selected scope, not automated proof of OEM licensing, hidden geometry, safe operating limits or entire machine acceptance. Source changes require a new review; normal repairs and PM are not gated by this optional visual record.</p>
      </>}
    </CardContent>
  </Card>;
}
export function MachineEngineeringEvidencePanel({assetId,onOpenSetupTab}:{assetId:string;onOpenSetupTab?:OpenSetupTab}){
  const {hasPermission,isAdmin}=useAuthStore();
  if(!isAdmin()&&!hasPermission('digital_twin.manage'))return null;
  return <EvidenceWorkspace key={assetId} assetId={assetId} onOpenSetupTab={onOpenSetupTab}/>;
}
