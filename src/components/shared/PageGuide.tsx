'use client';

import {useState} from 'react';
import {BookOpen,CheckCircle2,ChevronLeft,ChevronRight,FileText,ArrowDown,Lightbulb,ShieldCheck,Search} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {ResponsiveDialog} from '@/components/shared/ResponsiveDialog';
import {PAGE_GUIDES,type PageGuide as Guide} from '@/lib/page-guides';
import {useAuthStore} from '@/stores/authStore';
import {useNavigationStore} from '@/stores/navigationStore';
import {pageHasPermission,pageModuleIsEnabled,pageModuleStateResolved} from '@/lib/page-access';
import type {PageName} from '@/types';

/** Screen-shaped examples are intentionally non-interactive and use no live records. */
function ExampleScreen({guide,finished}:{guide:Guide;finished:boolean}){
 return <figure className="min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm" aria-label={finished?'Illustrated expected result':'Illustrated example screen'}>
  <div className="flex items-center gap-2 border-b bg-muted/60 px-3 py-2">
   <span className="flex gap-1" aria-hidden="true"><span className="h-2 w-2 rounded-full bg-red-400"/><span className="h-2 w-2 rounded-full bg-amber-400"/><span className="h-2 w-2 rounded-full bg-emerald-400"/></span>
   <span className="min-w-0 truncate text-xs font-medium">iAssetsPro / {guide.title}</span>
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
     <div className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-primary"/><span className="break-words text-sm font-semibold">{guide.title}</span></div>
     <span className="rounded-md border px-2 py-1 text-[10px] font-medium text-muted-foreground">Example only</span>
    </div>
    {finished?<div className="space-y-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3"><CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400"/><p className="text-xs font-semibold">Expected result</p><p className="break-words text-xs">{guide.result}</p><div className="grid gap-2 border-t pt-2">{guide.fields.slice(0,2).map(f=><div key={f.label} className="grid min-w-0 gap-1 text-xs"><span className="text-muted-foreground">{f.label}</span><span className="break-words font-medium">{f.value}</span></div>)}</div></div>:<div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
     {guide.fields.map(f=><div key={f.label} className="min-w-0 space-y-1"><span className="block text-[11px] font-medium">{f.label}</span><span className="block min-h-9 break-words rounded-md border border-primary/30 bg-primary/5 px-2 py-2 text-xs">{f.value}</span></div>)}
     <p className="text-[11px] text-muted-foreground sm:col-span-2">Example values and relevant information, not a live form.</p>
    </div>}
   </div>
  </div>
  <figcaption className="border-t bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground">Illustrated training view • fictional records • not an exact screenshot</figcaption>
 </figure>;
}

export function PageGuide({page,title}:{page:string;title:string}){
 const guide=PAGE_GUIDES[page];
 const [open,setOpen]=useState(false);
 const [step,setStep]=useState(0);
 const [query,setQuery]=useState('');
 const navigate=useNavigationStore(s=>s.navigate);
 const modules=useNavigationStore(s=>s.enabledModules);
 const hasPermission=useAuthStore(s=>s.hasPermission);
 const isAdmin=useAuthStore(s=>s.isAdmin);
 if(!guide)return null;
 const allowed=(id:string)=>!!PAGE_GUIDES[id]&&(!id.startsWith('settings-')||id==='settings-preferences'||isAdmin())&&pageModuleStateResolved(id,modules)&&pageModuleIsEnabled(id,modules)&&pageHasPermission(id,hasPermission,isAdmin());
 const related=guide.related.filter(allowed);
 const search=query.trim().toLowerCase();
 const found=search?Object.entries(PAGE_GUIDES).filter(([id,g])=>allowed(id)&&(g.title+' '+g.purpose).toLowerCase().includes(search)).slice(0,12):[];
 const go=(id:string)=>{if(!allowed(id))return;setOpen(false);navigate(id as PageName);};
 return <>
  <Button type="button" variant="outline" size="sm" aria-label={'Page Guide: '+title} title="Page Guide" data-testid="page-guide-trigger" className="h-8 shrink-0 gap-1.5 px-2 sm:px-3" onClick={()=>{setStep(0);setQuery('');setOpen(true);}}>
   <BookOpen className="h-4 w-4 text-primary"/><span className="hidden md:inline text-xs">Page Guide</span>
  </Button>
  <ResponsiveDialog open={open} onOpenChange={setOpen} title={<span className="flex min-w-0 items-center gap-2"><BookOpen className="h-5 w-5 shrink-0 text-primary"/><span className="truncate">Page Guide: {guide.title}</span></span>} description="Learn the workflow with examples before changing any records." size="extra-wide"
   footer={<div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs text-muted-foreground">Step {step+1} of {guide.steps.length}</span><div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" disabled={step===0} onClick={()=>setStep(s=>s-1)}><ChevronLeft className="h-4 w-4"/>Previous</Button><Button type="button" size="sm" onClick={()=>step===guide.steps.length-1?setOpen(false):setStep(s=>s+1)}>{step===guide.steps.length-1?'Done':'Next'}{step<guide.steps.length-1&&<ChevronRight className="h-4 w-4"/>}</Button></div></div>}>
   <div className="space-y-5" data-testid="page-guide-content">
    <section className="rounded-xl border bg-gradient-to-br from-primary/10 via-card to-card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-primary">What this page does</p><p className="mt-2 text-sm leading-relaxed">{guide.purpose}</p></section>
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
     <section className="min-w-0 space-y-3"><h3 className="font-semibold">How to use this page</h3><ol className="space-y-2">{guide.steps.map((instruction,index)=><li key={index}><button type="button" aria-current={step===index?'step':undefined} className={'flex w-full min-w-0 items-start gap-3 rounded-lg border p-3 text-left transition-colors '+(step===index?'border-primary bg-primary/10':'hover:bg-muted/50')} onClick={()=>setStep(index)}><span className={'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold '+(step===index?'bg-primary text-primary-foreground':'bg-muted text-muted-foreground')}>{index+1}</span><span className="min-w-0 break-words text-sm leading-relaxed">{instruction}</span></button></li>)}</ol></section>
     <section className="min-w-0 space-y-3"><h3 className="font-semibold">Visual walkthrough</h3><ExampleScreen guide={guide} finished={step===guide.steps.length-1}/><div className="flex items-center justify-center gap-2 text-xs text-muted-foreground"><ArrowDown className="h-4 w-4"/>Review the expected outcome</div><div className="rounded-lg border bg-emerald-500/5 p-3 text-sm"><p className="flex items-center gap-2 font-medium"><CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400"/>What success looks like</p><p className="mt-1 leading-relaxed">{guide.result}</p></div></section>
    </div>
    <section className="rounded-lg border p-3"><h3 className="flex items-center gap-2 text-sm font-semibold"><Lightbulb className="h-4 w-4 text-amber-500"/>Practical example</h3><p className="mt-2 break-words text-sm leading-relaxed">{guide.example}</p></section>
    <section className="rounded-lg border bg-muted/30 p-3"><h3 className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4"/>Before you proceed</h3><p className="mt-2 text-sm leading-relaxed">{guide.caution}</p></section>
    {related.length>0&&<section className="space-y-2"><h3 className="text-sm font-semibold">Related authorized workspaces</h3><div className="flex flex-wrap gap-2">{related.map(id=><Button type="button" key={id} size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal text-left" onClick={()=>go(id)}>{PAGE_GUIDES[id].title}<ChevronRight className="ml-1 h-3 w-3"/></Button>)}</div></section>}
    <section className="space-y-2 border-t pt-4"><label htmlFor="page-guide-search" className="text-sm font-semibold">Find another page guide</label><div className="flex items-center gap-2 rounded-md border px-3"><Search className="h-4 w-4 shrink-0 text-muted-foreground"/><input id="page-guide-search" className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder="Search authorized workspaces…" value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/></div>{search&&<div className="grid gap-1">{found.length===0?<p className="text-sm text-muted-foreground">No matching authorized workspaces.</p>:found.map(([id,g])=><Button key={id} type="button" variant="ghost" className="h-auto min-h-9 justify-start whitespace-normal text-left" onClick={()=>go(id)}>{g.title}</Button>)}</div>}</section>
   </div>
  </ResponsiveDialog>
 </>;
}
