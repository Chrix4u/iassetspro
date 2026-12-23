'use client';

import {useEffect,useRef,useState} from 'react';
import Image from 'next/image';
import {BookOpen,CheckCircle2,ChevronLeft,ChevronRight,FileText,ArrowDown,Lightbulb,ShieldCheck,Search,GitBranch,Wrench,ClipboardCheck,Factory} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {ResponsiveDialog} from '@/components/shared/ResponsiveDialog';
import {PAGE_GUIDES} from '@/lib/page-guides';
import {getPageGuideSteps,type GuideStep} from '@/lib/page-guide-steps';
import {useAuthStore} from '@/stores/authStore';
import {useNavigationStore} from '@/stores/navigationStore';
import {pageHasPermission,pageModuleIsEnabled,pageModuleStateResolved} from '@/lib/page-access';
import type {PageName} from '@/types';

/** Screen-shaped examples are intentionally non-interactive and use no live records. */
function ExampleScreen({title,detail,finished,step}:{title:string;detail:GuideStep;finished:boolean;step:number}){
 return <figure className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm" aria-label={finished?'Illustrated expected result':'Illustrated example screen'}>
  <div className="flex items-center gap-2 border-b bg-muted/60 px-3 py-2">
   <span className="flex gap-1" aria-hidden="true"><span className="h-2 w-2 rounded-full bg-red-400"/><span className="h-2 w-2 rounded-full bg-amber-400"/><span className="h-2 w-2 rounded-full bg-emerald-400"/></span>
   <span className="min-w-0 truncate text-xs font-medium">iAssetsPro / {title}</span>
  </div>
  <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] sm:grid-cols-[100px_minmax(0,1fr)]">
   <div className="hidden space-y-3 border-r bg-muted/30 p-3 sm:block" aria-hidden="true">
    <span className="block h-2 w-14 rounded bg-muted-foreground/30"/>
    <span className="block h-2 w-12 rounded bg-muted-foreground/20"/>
    <span className="block h-6 rounded bg-primary/15"/>
    <span className="block h-2 w-10 rounded bg-muted-foreground/20"/>
   </div>
   <div className="min-w-0 space-y-3 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
     <div className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-primary"/><span className="break-words text-sm font-semibold">{title}</span></div>
     <span className="rounded-md border px-2 py-1 text-[10px] font-medium text-muted-foreground">Example only</span>
    </div>
    <div className="rounded-lg border border-primary/40 bg-primary/5 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-primary">Step {step+1} · what to do</p><p className="mt-1 text-xs leading-relaxed">{detail.title}</p></div>
    {finished?<div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3"><CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400"/><p className="text-xs font-semibold">Expected result</p><p className="break-words text-xs">{detail.outcome}</p><div className="grid gap-2 border-t pt-2">{detail.fields.slice(0,2).map(f=><div key={f.label} className="grid min-w-0 gap-1 text-xs"><span className="text-muted-foreground">{f.label}</span><span className="break-words font-medium">{f.value}</span></div>)}</div></div>:<div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
     {detail.fields.map(f=><div key={f.label} className="min-w-0 space-y-1"><span className="block text-[11px] font-medium">{f.label}</span><span className="block min-h-9 break-words rounded-md border border-primary/30 bg-primary/5 px-2 py-2 text-xs">{f.value}</span></div>)}
     <p className="text-[11px] text-muted-foreground sm:col-span-2">Example values and relevant information, not a live form.</p>
    </div>}
   </div>
  </div>
  <figcaption className="border-t bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">Illustrated training view • fictional records • not an exact screenshot</figcaption>
 </figure>;
}

function WorkflowIllustration({page,step}:{page:string;step:number}){
 const isHierarchy=page==='settings-hierarchy'||page==='assets-hierarchy';
 const repairs=['maintenance-requests','create-mr','maintenance-work-orders','wo-detail','repairs-completion'].includes(page);
 if(!isHierarchy&&!repairs)return null;
 const stages=isHierarchy?[
  {label:'Hierarchy system',value:'Plant structure',icon:GitBranch},
  {label:'Level 1',value:'Plant',icon:Factory},
  {label:'Level 2',value:'Department',icon:GitBranch},
  {label:'Level 3',value:'Functional location',icon:GitBranch},
 ]:[
  {label:'Report fault',value:'Machine-level request',icon:Factory},
  {label:'Supervisor review',value:'Authorized decision',icon:ClipboardCheck},
  {label:'Plan and execute',value:'Work order and evidence',icon:Wrench},
  {label:'Verify and close',value:'Recorded completion',icon:CheckCircle2},
 ];
 const active=isHierarchy?Math.min(3,Math.max(0,step-1)):page==='maintenance-work-orders'||page==='wo-detail'?Math.min(3,2+(step>2?1:0)):page==='repairs-completion'?3:step>=4?1:0;
 return <figure className="space-y-2 rounded-lg border p-3"><figcaption className="text-xs font-semibold">{isHierarchy?'Example location structure':'Example repair lifecycle'}</figcaption><div className="space-y-1">{stages.map(({label,value,icon:Icon},i)=><div key={label}>{i>0&&<div className="flex justify-center text-muted-foreground"><ArrowDown className="h-3.5 w-3.5"/></div>}<div className={'flex items-center gap-2 rounded-md border p-2 '+(i===active?'border-primary bg-primary/10':'bg-muted/30')}><Icon className="h-4 w-4 shrink-0 text-primary"/><div className="min-w-0"><p className="text-xs font-medium">{label}</p><p className="text-[11px] text-muted-foreground">{value}</p></div></div></div>)}</div><p className="text-[11px] text-muted-foreground">Illustration only — actual state and actions depend on the selected record.</p></figure>;
}

function ReviewedFormScreenshot({page,fullAssets,visual}:{page:string;fullAssets:boolean;visual?:GuideStep['visual']}){
 const hierarchy=page==='settings-hierarchy'&&visual==='hierarchy';
 const request=fullAssets&&['maintenance-requests','create-mr'].includes(page)&&visual==='full-request';
 if(!hierarchy&&!request)return null;
 const file=hierarchy?'actual-create-hierarchy':'actual-new-request';
 const title=hierarchy?'Create Hierarchy System':'Create Maintenance Request (full Assets module)';
 return <section className="min-w-0 space-y-3 rounded-lg border p-3" data-testid="reviewed-form-screenshot">
  <h3 className="font-semibold">Actual screen: {title}</h3>
  <p className="text-xs text-muted-foreground">Verified screenshot from the isolated training installation. Example or blank values only. Controls and availability may differ by role and version.</p>
  <figure className="overflow-hidden rounded-md border bg-muted/20">
   <div className="hidden sm:block"><Image src={'/help/screenshots/'+file+'-desktop.png'} alt={title+' desktop form'} width={hierarchy?1024:512} height={hierarchy?776:752} unoptimized className="h-auto w-full"/></div>
   <div className="sm:hidden"><Image src={'/help/screenshots/'+file+'-mobile.png'} alt={title+' mobile form'} width={390} height={hierarchy?777:780} unoptimized className="h-auto w-full"/></div>
   <figcaption className="space-y-1 p-3 text-xs"><p className="font-medium">What to look for</p>{hierarchy?<><p>1. Enter Name and System Code.</p><p>2. Select purpose and coding rules.</p><p>3. Scroll to Hierarchy levels, configure the levels, then use Create Hierarchy.</p></>:<><p>1. Enter Title and Description.</p><p>2. Choose Registered Asset or Manual Entry, then select or enter the equipment.</p><p>3. Review location, priority and applicable details before Submit Request. This screenshot is from the full Assets workflow; standalone Repairs uses its machine register instead.</p></>}<a className="inline-block pt-2 font-medium text-primary underline" href={'/help/screenshots/'+file+'-desktop.png'} target="_blank" rel="noopener noreferrer">Open full-size screenshot</a></figcaption>
  </figure>
 </section>;
}

const standaloneScreens=[
 {id:'manual-request',title:'Manual machine request',height:704,steps:['Enter machine manually when your workflow permits it.','Enter the actual machine name and fault title, describe the observations, and complete the remaining required fields.','Scroll through the form to check priority, machine-down state and other applicable information before submitting.']},
 {id:'registered-request',title:'Registered machine request',height:708,steps:['Select registered machine.','Wait for the machine selector to finish loading, then search by name or code and select the correct machine.','Describe the fault and complete the applicable fields before submitting.']},
 {id:'machine-register',title:'Basic machine registration (administrator)',height:810,steps:['Select registered machine, then Register machine.','Enter a unique machine code, name and plant. Location is optional.','Scroll inside the registration panel to Save machine. Saving the machine is separate from submitting the repair request.']}
] as const;
function StandaloneRepairScreens({page,enabled,admin,visual}:{page:string;enabled:boolean;admin:boolean;visual?:GuideStep['visual']}){
 if(!enabled||!['maintenance-requests','create-mr'].includes(page))return null;
 const available=standaloneScreens.filter(x=>x.id!=='machine-register'||admin);
 const screen=available.find(x=>x.id===visual);
 if(!screen)return null;
 const file='/help/screenshots/actual-standalone-'+screen.id;
 return <section className="min-w-0 space-y-3 rounded-lg border p-3" data-testid="standalone-repair-screenshots">
  <h3 className="font-semibold">Actual screens: standalone Repairs</h3>
  <p className="text-xs text-muted-foreground">Verified screenshots from the isolated training installation using fictional records. Select the workflow you need.</p>
  <figure className="overflow-hidden rounded-md border bg-muted/20">
   <div className="hidden sm:block"><Image src={file+'-desktop.png'} alt={screen.title+' desktop'} width={512} height={screen.height} unoptimized className="h-auto w-full"/></div>
   <div className="sm:hidden"><Image src={file+'-mobile.png'} alt={screen.title+' mobile'} width={390} height={828} unoptimized className="h-auto w-full"/></div>
   <figcaption className="space-y-2 p-3 text-xs"><p className="font-semibold">What to do</p><ol className="list-decimal space-y-1 pl-4">{screen.steps.map(instruction=><li key={instruction}>{instruction}</li>)}</ol><p className="text-muted-foreground">The screenshots show the visible portion of a scrollable form. Some controls may be below the visible area.</p><a className="inline-block pt-2 font-medium text-primary underline" href={file+'-desktop.png'} target="_blank" rel="noopener noreferrer">Open full-size screenshot</a></figcaption>
  </figure>
 </section>;
}

type Screenshot={file:string;title:string;caption:string;desktop:[number,number];mobile?:[number,number]};
const workScreens:Partial<Record<NonNullable<GuideStep['visual']>,Screenshot>>={
 'weekly-records':{file:'actual-weekly-records',title:'Weekly Production Records',caption:'Find the reporting week and editable row. On mobile, use Filters or View to reveal the section you need.',desktop:[1440,510],mobile:[390,844]},
 'report-filters':{file:'actual-report-filters',title:'Machine Performance Reports filters',caption:'The desktop controls share one row. On a narrow screen the fields stack and Apply filters and Reset filters stay together.',desktop:[1440,360],mobile:[390,844]},
 'report-results':{file:'actual-report-results',title:'Consolidated machine performance table',caption:'Compare operating time, failures and repair downtime across the same grouped row. Open the full-size image to read all columns.',desktop:[1400,109]},
 'asset-register':{file:'actual-asset-register',title:'Asset Register',caption:'Find the machine using its name or tag. Filters and available actions depend on the current view and role.',desktop:[1440,440],mobile:[390,844]},
 'asset-create':{file:'actual-asset-create',title:'Create Asset form',caption:'Enter the required Name and Asset Tag. Scroll to the plant and functional location fields before reviewing your draft.',desktop:[1088,810],mobile:[390,777]},
};

function WorkAreaScreenshot({visual}:{visual?:GuideStep['visual']}){
 const screen=visual?workScreens[visual]:undefined;
 if(!screen)return null;
 const base='/help/screenshots/'+screen.file;
 const desktop=base+'-desktop.webp';
 return <figure className="overflow-hidden rounded-lg border bg-card" data-testid="page-guide-workspace-screenshot">
  <h4 className="px-3 pt-3 text-sm font-semibold">Actual screen: {screen.title}</h4>
  <p className="px-3 py-2 text-xs text-muted-foreground">Captured from the application with fictional training data, not customer records.</p>
  <Image src={desktop} alt={screen.title+' desktop example'} width={screen.desktop[0]} height={screen.desktop[1]} unoptimized className={'h-auto w-full '+(screen.mobile?'hidden sm:block':'')}/>
  {screen.mobile&&<Image src={base+'-mobile.webp'} alt={screen.title+' mobile example'} width={screen.mobile[0]} height={screen.mobile[1]} unoptimized className="h-auto w-full sm:hidden"/>}
  <figcaption className="space-y-2 px-3 py-2 text-xs"><p>{screen.caption}</p><a href={desktop} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">Open full-size screenshot</a></figcaption>
 </figure>;
}

export function PageGuide({page,title}:{page:string;title:string}){
 const guide=PAGE_GUIDES[page];
 const [open,setOpen]=useState(false);
 const [step,setStep]=useState(0);
 const [query,setQuery]=useState('');
 const navigationPane=useRef<HTMLDivElement>(null);
 const walkthroughPane=useRef<HTMLDivElement>(null);
 // Reset only the walkthrough when changing steps. Reveal the active step within
 // its own navigation scroller, rather than scrolling any outer dialog ancestor.
 useEffect(()=>{
  if(!open)return;
  if(walkthroughPane.current)walkthroughPane.current.scrollTop=0;
  const nav=navigationPane.current;
  const current=nav?.querySelector<HTMLElement>('[aria-current="step"]');
  if(nav&&current){
   const viewport=nav.getBoundingClientRect(),item=current.getBoundingClientRect();
   if(item.top<viewport.top)nav.scrollTop+=item.top-viewport.top;
   else if(item.bottom>viewport.bottom)nav.scrollTop+=item.bottom-viewport.bottom;
  }
 },[open,step,page]);
 const navigate=useNavigationStore(s=>s.navigate);
 const modules=useNavigationStore(s=>s.enabledModules);
 const hasPermission=useAuthStore(s=>s.hasPermission);
 const isAdmin=useAuthStore(s=>s.isAdmin);
 if(!guide)return null;
 const allowed=(id:string)=>!!PAGE_GUIDES[id]&&(!id.startsWith('settings-')||id==='settings-preferences'||isAdmin())&&pageModuleStateResolved(id,modules)&&pageModuleIsEnabled(id,modules)&&pageHasPermission(id,hasPermission,isAdmin());
 const details=getPageGuideSteps(page,guide,{standaloneRepairs:modules?.has('repairs')===true&&!modules.has('assets'),admin:isAdmin()});
 const current=details[Math.min(step,details.length-1)];
 const related=guide.related.filter(allowed);
 const search=query.trim().toLowerCase();
 const found=search?Object.entries(PAGE_GUIDES).filter(([id,g])=>allowed(id)&&(g.title+' '+g.purpose).toLowerCase().includes(search)).slice(0,12):[];
 const go=(id:string)=>{if(!allowed(id))return;setOpen(false);navigate(id as PageName);};
 return <>
  <Button type="button" variant="outline" size="sm" aria-label={'Page Guide: '+title} title="Page Guide" data-testid="page-guide-trigger" className="h-8 shrink-0 gap-1.5 px-2 sm:px-3" onClick={()=>{setStep(0);setQuery('');setOpen(true);}}>
   <BookOpen className="h-4 w-4 text-primary"/><span className="hidden md:inline text-xs">Page Guide</span>
  </Button>
  <ResponsiveDialog open={open} onOpenChange={setOpen} title={<span className="flex min-w-0 items-center gap-2"><BookOpen className="h-5 w-5 shrink-0 text-primary"/><span className="truncate">Page Guide: {guide.title}</span></span>} description="Learn the workflow with examples before changing any records." size="explorer" className="h-[92dvh] sm:h-[90dvh]" bodyClassName="flex flex-col overflow-hidden"
   footer={<div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Step {step+1} of {details.length}</span><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" data-testid="page-guide-close" aria-label="Close Page Guide" onClick={()=>setOpen(false)}>Close</Button><Button type="button" variant="outline" size="sm" disabled={step===0} onClick={()=>setStep(s=>s-1)}><ChevronLeft className="h-4 w-4"/>Previous</Button><Button type="button" size="sm" onClick={()=>step===details.length-1?setOpen(false):setStep(s=>s+1)}>{step===details.length-1?'Done':'Next'}{step<details.length-1&&<ChevronRight className="h-4 w-4"/>}</Button></div></div>}>
   <div className="grid flex-1 min-h-0 min-w-0 gap-3 overflow-hidden grid-rows-[minmax(0,0.38fr)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)] md:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] md:gap-4" data-testid="page-guide-content">
     <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-muted/20" aria-label="Guide navigation">
      <div className="shrink-0 border-b bg-background px-3 py-2"><h3 className="text-sm font-semibold md:text-base">How to use this page</h3><p className="hidden text-xs text-muted-foreground md:block">Select a step to view its instructions.</p></div>
      <div ref={navigationPane} data-testid="page-guide-navigation-scroll" role="region" aria-label="Guide steps" tabIndex={0} className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-2 [scrollbar-gutter:stable]"><ol className="space-y-2">{details.map((detail,index)=><li key={index}><button type="button" aria-current={step===index?'step':undefined} className={'flex w-full min-w-0 items-start gap-3 rounded-lg border p-3 text-left transition-colors '+(step===index?'border-primary bg-primary/10':'hover:bg-muted/50')} onClick={()=>setStep(index)}><span className={'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold '+(step===index?'bg-primary text-primary-foreground':'bg-muted text-muted-foreground')}>{index+1}</span><span className="min-w-0 break-words text-sm leading-relaxed"><span className="block font-medium">{detail.title}</span><span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{detail.instruction}</span></span></button></li>)}</ol></div></section>
     <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border" aria-label="Guide walkthrough">
      <div className="shrink-0 border-b bg-background px-3 py-2"><h3 className="text-sm font-semibold md:text-base">Visual walkthrough</h3><p className="hidden text-xs text-muted-foreground md:block">Step {step+1} of {details.length} · Examples and screenshots</p></div>
      <div ref={walkthroughPane} data-testid="page-guide-walkthrough-scroll" role="region" aria-label="Walkthrough content" tabIndex={0} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain p-3 [scrollbar-gutter:stable]">
      <section className="rounded-xl border bg-gradient-to-br from-primary/10 via-card to-card p-3" aria-live="polite">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Step {step+1}</p>
        <h4 className="mt-1 text-base font-semibold">{current.title}</h4>
        <p className="mt-1 text-sm leading-relaxed" data-testid="page-guide-step-instruction">{current.instruction}</p>
      </section>
      <section className="rounded-lg border p-3" data-testid="page-guide-step-fields">
        <h4 className="text-sm font-semibold">Fields to check</h4>
        <dl className="mt-2 grid gap-3 sm:grid-cols-2">{current.fields.map(f=><div key={f.label} className="min-w-0 break-words"><dt className="text-sm font-medium">{f.label}</dt><dd className="text-xs text-muted-foreground">{f.description}</dd><dd className="mt-1 text-xs">Example: {f.value}</dd></div>)}</dl>
      </section>
      <section className="rounded-lg border p-3" data-testid="page-guide-step-controls">
        <h4 className="text-sm font-semibold">What the controls do</h4>
        <dl className="mt-2 space-y-2">{current.controls.map(c=><div key={c.label} className="min-w-0 break-words"><dt className="text-sm font-medium">{c.label}</dt><dd className="text-xs text-muted-foreground">{c.description}</dd></div>)}</dl>
      </section>
      <section className="rounded-lg border p-3"><h4 className="flex items-center gap-2 text-sm font-semibold"><Lightbulb className="h-4 w-4 text-amber-500"/>Practical example</h4><p className="mt-2 break-words text-sm leading-relaxed" data-testid="page-guide-step-example">{current.example}</p></section>
      <ExampleScreen title={guide.title} detail={current} finished={step===details.length-1} step={step}/>
      <WorkflowIllustration page={page} step={step}/>
      <WorkAreaScreenshot visual={current.visual}/>
      <ReviewedFormScreenshot page={page} visual={current.visual} fullAssets={modules?.has('assets')===true}/>
      <StandaloneRepairScreens page={page} visual={current.visual} enabled={modules?.has('repairs')===true&&!modules.has('assets')} admin={isAdmin()}/>
      <div className="rounded-lg border bg-emerald-500/5 p-3 text-sm"><p className="flex items-center gap-2 font-medium"><CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400"/>What success looks like</p><p className="mt-1 leading-relaxed">{current.outcome}</p></div>
      <details className="rounded-lg border bg-muted/30 p-3"><summary className="cursor-pointer text-sm font-semibold"><ShieldCheck className="mr-1 inline h-4 w-4"/>Page precautions</summary><p className="mt-2 text-sm leading-relaxed">{guide.caution}</p></details>
    {related.length>0&&<section className="space-y-2"><h3 className="text-sm font-semibold">Related authorized workspaces</h3><div className="flex flex-wrap gap-2">{related.map(id=><Button type="button" key={id} size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal text-left" onClick={()=>go(id)}>{PAGE_GUIDES[id].title}<ChevronRight className="ml-1 h-3 w-3"/></Button>)}</div></section>}
    <section className="space-y-2 border-t pt-4"><label htmlFor="page-guide-search" className="text-sm font-semibold">Find another page guide</label><div className="flex items-center gap-2 rounded-md border px-3"><Search className="h-4 w-4 shrink-0 text-muted-foreground"/><input id="page-guide-search" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder="Search authorized workspaces…" value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/></div>{search&&<div className="grid gap-1">{found.length===0?<p className="text-sm text-muted-foreground">No matching authorized workspaces.</p>:found.map(([id,g])=><Button key={id} type="button" variant="ghost" className="h-auto min-h-9 justify-start whitespace-normal text-left" onClick={()=>go(id)}>{g.title}</Button>)}</div>}</section>
      </div>
     </section>
   </div>
  </ResponsiveDialog>
 </>;
}
