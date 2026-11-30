'use client';
import {useEffect,useRef,useState} from 'react';
import {api} from '@/lib/api';
import {GoogleGroundedAnswer} from './GoogleGroundedAnswer';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Textarea} from '@/components/ui/textarea';
import {Checkbox} from '@/components/ui/checkbox';
import {Badge} from '@/components/ui/badge';
import {Download,ExternalLink,Search,Upload} from 'lucide-react';
import {isImageSource} from '@/lib/assets/engineering-source-discovery';
import type {EngineeringSources,SourceCandidate,AcquiredSource,ReferenceMarker} from '@/lib/assets/engineering-source-discovery';

type ReferenceComponent={id:string;componentCode:string;name:string;specification?:string|null};
export function EngineeringSourceWorkspace({assetId,components=[],selectedComponent,onComponentSelect}:{assetId:string;components?:ReferenceComponent[];selectedComponent?:ReferenceComponent|null;onComponentSelect?:(id:string)=>void}){
 const endpoint='/api/assets/'+encodeURIComponent(assetId)+'/engineering-sources';
 const [data,setData]=useState<EngineeringSources|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [consent,setConsent]=useState(false);
 const [publicName,setPublicName]=useState('');
 const [candidateReference,setCandidateReference]=useState(true);
 const [imagePreview,setImagePreview]=useState<{id:string;url:string}|null>(null);
 const [markers,setMarkers]=useState<ReferenceMarker[]>([]);
 const [markerRevision,setMarkerRevision]=useState<string|null|undefined>(undefined);
 const [markerTarget,setMarkerTarget]=useState('');
 const [markerEditing,setMarkerEditing]=useState(false);
 const [markerNotice,setMarkerNotice]=useState('');
 let linkedRefs:number[]=[];
 try{const raw=JSON.parse(selectedComponent?.specification||'{}')?.aiDraft?.sourceRefs;if(Array.isArray(raw))linkedRefs=raw.filter((n:unknown)=>typeof n==='number'&&Number.isInteger(n)&&n>0&&n<=12);}catch{/* unrecognized draft */}
 useEffect(()=>()=>{if(imagePreview)URL.revokeObjectURL(imagePreview.url);},[imagePreview]);
 const [authorized,setAuthorized]=useState(false);
 const [file,setFile]=useState<File|null>(null);
 const fileInput=useRef<HTMLInputElement>(null);
 const [sourceUrl,setSourceUrl]=useState('');
 const [revision,setRevision]=useState('');
 const [authorization,setAuthorization]=useState('');
 const [method,setMethod]=useState<'upload'|'public-download'>('upload');
 useEffect(()=>{
  let cancelled=false;
  api.get<EngineeringSources>(endpoint).then(r=>{if(cancelled)return;if(r.success&&r.data)setData(r.data);else setError(r.error||'Unable to load engineering sources');}).catch(()=>{if(!cancelled)setError('Unable to load engineering sources');});
  return()=>{cancelled=true;};
 },[endpoint]);
 const search=async()=>{
  if(busy||!consent)return;
  setBusy(true);setError('');
  try{
   const r=await api.post<EngineeringSources>(endpoint,{action:'search',confirmPublicSearch:true,...(publicName.trim()?{publicName:publicName.trim()}:{})},{timeout:120000});
   if(r.success&&r.data)setData(r.data);else setError(r.error||'Unable to search sources');
  }catch{setError('Search is unavailable');}finally{setBusy(false);setConsent(false);}
 };
 const choose=(candidate:SourceCandidate)=>{
  // Do not automatically copy signed URLs or trigger any network retrieval.
  try{const url=new URL(candidate.url);url.search='';url.hash='';setSourceUrl(url.href);}catch{setSourceUrl('');}
  setAuthorized(false);setMethod('upload');
 };
 const acquire=async()=>{
  if(busy||!authorized)return;
  setBusy(true);setError('');
  try{
   const form=new FormData();
   form.append('method',method);form.append('authorized','true');form.append('candidateReference',String(candidateReference));form.append('revision',revision.trim());
   form.append('authorization',authorization.trim());form.append('sourceUrl',sourceUrl.trim());
   if(method==='upload'&&file)form.append('file',file);
   const result=await api.post<AcquiredSource>(endpoint,form,{timeout:60000});
   if(!result.success||!result.data){setError(result.error||'Unable to acquire original file');return;}
   const saved=result.data;
   setData(old=>old?{...old,files:[saved,...old.files]}:old);
   setFile(null);if(fileInput.current)fileInput.current.value='';setAuthorized(false);setRevision('');setAuthorization('');
  }catch{setError('Unable to acquire original file');}finally{setBusy(false);}
 };
 const previewImage=async(source:AcquiredSource)=>{
  if(busy||!isImageSource(source.format))return;setBusy(true);setError('');
  try{const response=await api.getRaw(endpoint+'?file='+encodeURIComponent(source.id),{cache:'no-store',timeout:60000});if(!response.ok)throw Error('Protected reference retrieval failed');
   const mime=source.format==='jpg'||source.format==='jpeg'?'image/jpeg':'image/'+source.format;
   const url=URL.createObjectURL(new Blob([await response.arrayBuffer()],{type:mime}));setImagePreview({id:source.id,url});setMarkers([]);setMarkerRevision(undefined);setMarkerTarget('');setMarkerEditing(false);setMarkerNotice('');
   const mapped=await api.get<{markers:ReferenceMarker[];revision:string|null}>(endpoint+'?markers='+encodeURIComponent(source.id),{cache:'no-store'});if(!mapped.success||!mapped.data||!('revision' in mapped.data))throw Error(mapped.error||'Unable to load saved markers; reopen the reference image');setMarkers(mapped.data.markers);setMarkerRevision(mapped.data.revision);
  }catch{setError('Unable to preview protected reference');}finally{setBusy(false);}
 };
 const saveMarkers=async()=>{if(!imagePreview||busy||markerRevision===undefined)return;setBusy(true);setMarkerNotice('');setError('');try{const res=await api.post<{markers:ReferenceMarker[];revision:string}>(endpoint,{action:'map-reference',sourceId:imagePreview.id,markers,expectedRevision:markerRevision});if(!res.success||!res.data){if(res.status===409){setMarkerRevision(undefined);setMarkerEditing(false);}throw Error(res.error||'Unable to save reference markers');}setMarkers(res.data.markers);setMarkerRevision(res.data.revision);setMarkerNotice('Reference markers saved. They are not installed-machine evidence.');setMarkerEditing(false);}catch(e){setError(e instanceof Error?e.message:'Unable to save reference markers');}finally{setBusy(false);}};
 const retrieve=async(source:AcquiredSource)=>{
  setBusy(true);setError('');
  try{
   const response=await api.getRaw(endpoint+'?file='+encodeURIComponent(source.id),{cache:'no-store',timeout:60000});
   if(!response.ok)throw Error('Protected source retrieval or integrity check failed');
   const blob=await response.blob(),url=URL.createObjectURL(blob);
   const a=document.createElement('a');a.href=url;a.download=source.filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setError(e instanceof Error?e.message:'Unable to retrieve source');}finally{setBusy(false);}
 };
 return <section className="min-w-0 space-y-3 rounded-lg border p-3" data-testid="engineering-source-workspace">
  <h3 className="text-sm font-semibold">Engineering source discovery & original files</h3>
  <p className="text-xs leading-relaxed text-muted-foreground">Find existing plant documents or search public manufacturer catalogues. Only actual returned sources are listed; no AI-invented download URLs.</p>
  {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
  {!data?<p role="status" className="text-xs text-muted-foreground">Loading source register…</p>:<>
   <div className="space-y-2">
    <p className="text-xs font-medium">Existing plant documents</p>
    {data.documents.length?data.documents.map(doc=><div key={doc.id} className="rounded border p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2"><strong className="break-words">{doc.title}</strong><Badge variant="outline">{doc.status}</Badge></div>
      <p className="break-words text-muted-foreground">{doc.documentNumber} · Revision {doc.revision} · {doc.hasFile?'File registered':'Metadata only'}</p>
      <Button size="sm" variant="ghost" type="button" onClick={()=>{setAuthorization(old=>(old?old+'\n':'')+'Existing plant document '+doc.documentNumber+' revision '+doc.revision);setRevision(doc.revision);setAuthorized(false);}}>Use document reference</Button>
    </div>):<p className="text-xs text-muted-foreground">No matching permitted plant documents were found.</p>}
   </div>
   {selectedComponent&&<div className="rounded border p-2 space-y-1 text-xs"><strong>Candidate evidence: {selectedComponent.name}</strong><p className="text-muted-foreground">Model-linked search excerpts only, not verified component identity.</p>{linkedRefs.length?linkedRefs.map(n=>{const source=data.draftCandidates?.[n-1];return source?<a key={n} href={source.url} target="_blank" rel="noopener noreferrer" className="block break-words underline">#{n} {source.title}</a>:null;}):<p>No source linked to this proposed component.</p>}</div>}
   <div className="space-y-2 rounded border p-2">
    <div className="flex flex-wrap items-center gap-2"><strong className="text-xs">Live manufacturer search</strong><Badge variant="outline">{data.provider==='gemini'?'Configured Gemini grounding':data.provider==='zai'?'Configured Z.ai provider':'Provider unavailable'}</Badge></div>
    <div className="space-y-1"><Label htmlFor="engineering-public-name">Public machine name / model (optional)</Label><Input id="engineering-public-name" value={publicName} onChange={e=>{setPublicName(e.target.value);setConsent(false);}} maxLength={180} placeholder="Only public equipment name; no factory or serial"/></div>
    <label className="flex items-start gap-2 text-xs"><Checkbox checked={consent} onCheckedChange={v=>setConsent(v===true)}/><span>Search publicly using only the explicitly entered public machine name, or the recorded manufacturer and model. This uses the selected provider and may consume its search allowance or incur usage charges. No serial number, plant name or private document is submitted.</span></label>
    <Button size="sm" type="button" disabled={busy||!consent||data.provider==='unconfigured'} onClick={()=>void search()}><Search className="mr-1 h-4 w-4"/>{busy?'Working…':'Find manuals, CAD and parts'}</Button>
    <p role="status" className="text-xs text-muted-foreground">{data.note}</p>
    {data.groundedAnswer&&<GoogleGroundedAnswer answer={data.groundedAnswer}/>}
    {data.candidates.map(candidate=><div key={candidate.url} className="min-w-0 space-y-1 rounded border p-2 text-xs">
      <div className="flex flex-wrap gap-1"><Badge variant="outline">{candidate.kind}</Badge>{candidate.identityMatch&&<Badge variant="outline">Make and model mentioned</Badge>}</div>
      <a href={candidate.url} target="_blank" rel="noopener noreferrer" className="flex items-start gap-1 break-words font-medium hover:underline"><ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0"/><span className="min-w-0 [overflow-wrap:anywhere]">{candidate.title}</span></a>
      <p className="break-all text-muted-foreground">{candidate.host}{candidate.published?' · '+candidate.published:''}</p>
      {candidate.snippet&&<p className="break-words">{candidate.snippet}</p>}
      <Button type="button" size="sm" variant="outline" onClick={()=>choose(candidate)}>Select source reference</Button>
    </div>)}
   </div>
   <div className="min-w-0 space-y-3 rounded border p-3">
    <p className="text-xs font-semibold">Acquire and retain the authorized original</p>
    <div className="flex flex-wrap gap-2">
     <Button type="button" size="sm" variant={method==='upload'?'default':'outline'} onClick={()=>{setMethod('upload');setAuthorized(false);}}><Upload className="mr-1 h-3.5 w-3.5"/>Upload original</Button>
     <Button type="button" size="sm" variant={method==='public-download'?'default':'outline'} onClick={()=>{setMethod('public-download');setAuthorized(false);}}><Download className="mr-1 h-3.5 w-3.5"/>Retrieve public file</Button>
    </div>
    <p className="text-xs text-muted-foreground">For login-protected OEM portals, sign in directly at the supplier, obtain the licensed original, then upload it. For public files, paste the direct HTTPS file URL from an enabled supplier. No portal passwords, session cookies or signed tokens are collected. Public server retrieval does not follow redirects.</p>
    <div className="space-y-1"><Label htmlFor="engineering-source-url">Public supplier reference / direct file URL {method==='upload'?'(optional)':''}</Label><Input id="engineering-source-url" type="url" value={sourceUrl} onChange={e=>{setSourceUrl(e.target.value);setAuthorized(false);}} maxLength={2048} placeholder="https://supplier.example/product-or-file"/></div>
    {method==='upload'&&<div className="space-y-1"><Label htmlFor="engineering-original-file">Original PDF, STEP, IGES, BREP or GLB (25 MB); PNG/JPEG/WebP (10 MB)</Label><Input id="engineering-original-file" ref={fileInput} className="min-w-0" type="file" accept=".pdf,.step,.stp,.iges,.igs,.brep,.glb,.png,.jpg,.jpeg,.webp" onChange={e=>{setFile(e.target.files?.[0]||null);setAuthorized(false);}}/></div>}
    <div className="space-y-1"><Label htmlFor="engineering-source-revision">Manufacturer drawing / document revision</Label><Input id="engineering-source-revision" value={revision} onChange={e=>{setRevision(e.target.value);setAuthorized(false);}} maxLength={140}/></div>
    <div className="space-y-1"><Label htmlFor="engineering-source-authorization">Owner, licence and authorized retention reference</Label><Textarea id="engineering-source-authorization" value={authorization} onChange={e=>{setAuthorization(e.target.value);setAuthorized(false);}} maxLength={2000}/></div>
    <label className="flex items-start gap-2 text-xs"><Checkbox checked={candidateReference} onCheckedChange={v=>{setCandidateReference(v===true);setAuthorized(false);}}/><span>Retain as model-level reference; exact installed machine and nameplate are not yet confirmed. Uncheck only when the installed identity is recorded.</span></label>
    <label className="flex items-start gap-2 text-xs"><Checkbox checked={authorized} onCheckedChange={v=>setAuthorized(v===true)}/><span>I have permission to obtain and retain this exact source for the selected machine. This is not OEM authenticity or safety approval.</span></label>
    <Button size="sm" type="button" disabled={busy||!authorized||revision.trim().length<2||authorization.trim().length<12||(method==='upload'?!file:!sourceUrl.trim())} onClick={()=>void acquire()}>{busy?'Working…':method==='upload'?'Store protected original':'Retrieve and store original'}</Button>
   </div>
   <div className="space-y-2">
    <p className="text-xs font-semibold">Protected original source register ({data.files.length})</p>
    {!data.files.length&&<p className="text-xs text-muted-foreground">No original source files retained for this machine.</p>}
    {data.files.map(source=><div key={source.id} className="min-w-0 space-y-1 rounded border p-2 text-xs">
      <div className="flex flex-wrap items-center gap-2"><strong className="break-words [overflow-wrap:anywhere]">{source.filename}</strong><Badge variant="outline">{source.identityScope==='model_candidate'?'Model reference':'Unverified original'}</Badge></div>
      <p className="text-muted-foreground">Revision {source.revision} · {(source.size/1024).toFixed(1)} KB · {source.method==='upload'?'Uploaded':'Public retrieval'}</p>
      <p className="break-all font-mono text-[10px]">SHA-256: {source.sha256}</p>
      <p className="break-words text-muted-foreground">{source.authorization}</p>
      {isImageSource(source.format)&&<><Button size="sm" type="button" variant="outline" disabled={busy} onClick={()=>void previewImage(source)}>View protected reference image</Button>{imagePreview?.id===source.id&&<div className="space-y-1"><div className="relative inline-block max-w-full"><img data-testid="protected-reference-image" src={imagePreview.url} alt={source.filename+' · model reference, not site evidence'} className={'block max-w-full max-h-96 object-contain rounded border '+(markerEditing?'cursor-crosshair':'')} onClick={event=>{if(!markerEditing||!markerTarget||busy||markerRevision===undefined)return;const box=event.currentTarget.getBoundingClientRect();const x=(event.clientX-box.left)/box.width,y=(event.clientY-box.top)/box.height;setMarkers(old=>[...old.filter(m=>m.componentId!==markerTarget),{componentId:markerTarget,x:Math.max(0,Math.min(1,x)),y:Math.max(0,Math.min(1,y))}].slice(0,60));}}/>{markers.map(m=><button type="button" key={m.componentId} disabled={markerEditing} aria-label={'Open '+(components.find(c=>c.id===m.componentId)?.name||'reference component')} onClick={()=>onComponentSelect?.(m.componentId)} className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-cyan-700 text-white w-6 h-6 shadow" style={{left:(m.x*100)+'%',top:(m.y*100)+'%'}}>+</button>)}</div>{components.length>0&&<div className="space-y-2"><label className="block text-xs">Map component on this reference<select aria-label="Reference marker component" value={markerTarget} onChange={e=>setMarkerTarget(e.target.value)} className="block w-full rounded border bg-background p-2"><option value="">Select registered component</option>{components.map(c=><option key={c.id} value={c.id}>{c.componentCode} · {c.name}</option>)}</select></label><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" disabled={!markerTarget||busy||markerRevision===undefined} onClick={()=>setMarkerEditing(x=>!x)}>{markerEditing?'Stop placing markers':'Place reference marker'}</Button><Button type="button" variant="outline" size="sm" disabled={!markerTarget||busy||markerRevision===undefined} onClick={()=>setMarkers(old=>old.filter(m=>m.componentId!==markerTarget))}>Remove selected marker</Button><Button type="button" size="sm" disabled={busy||markerRevision===undefined} onClick={()=>void saveMarkers()}>Save reference markers</Button></div>{markerRevision===undefined&&!busy&&<Button type="button" size="sm" variant="outline" onClick={()=>void previewImage(source)}>Reload saved markers</Button>}{markerEditing&&<p className="text-xs">Click the component position on the source image. This mapping describes the reference, not the installed machine.</p>}{markerNotice&&<p role="status" className="text-xs">{markerNotice}</p>}</div>}<p className="text-xs text-muted-foreground">Reference image only; exact installed-machine match not certified.</p><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={()=>setImagePreview(null)}>Close image</Button></div>}</>}
      <Button size="sm" type="button" variant="outline" disabled={busy} onClick={()=>void retrieve(source)}><Download className="mr-1 h-3.5 w-3.5"/>Retrieve original for review / conversion</Button>
    </div>)}
    <p className="text-xs text-muted-foreground">Retained originals are protected by plant access and verified on retrieval. Convert CAD using the existing offline handoff, then perform independent source checksum and component mapping review. Acquiring an original alone never certifies the machine.</p>
   </div>
  </>}
 </section>;
}
