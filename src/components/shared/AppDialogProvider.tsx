'use client';

import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import * as Radix from '@radix-ui/react-dialog';
import {AlertTriangle,CheckCircle2,Info,MessageSquareText,ShieldQuestion} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {cn} from '@/lib/utils';
import {AUTH_SESSION_EXPIRED_EVENT} from '@/lib/api';

type Tone='default'|'warning'|'destructive'|'success'|'info';
type Options={title:string;description:string;confirmLabel?:string;cancelLabel?:string;tone?:Tone};
type PromptOptions=Options&{label:string;placeholder?:string;defaultValue?:string;required?:boolean;maxLength?:number};
type Result=boolean|string|null;
type Request={id:number;kind:'alert'|'confirm'|'prompt';options:PromptOptions;resolve:(result:Result)=>void};
let active:Request|null=null,nextId=0,hosts=0;
const listeners=new Set<()=>void>();
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
const snapshot=()=>active;
const serverSnapshot=()=>null;
const notify=()=>listeners.forEach(fn=>fn());
const cancelled=(request:Request):Result=>request.kind==='prompt'?null:false;
function settle(request:Request,result:Result){
 if(active!==request)return;
 active=null;notify();request.resolve(result);
}
function request(kind:Request['kind'],options:PromptOptions):Promise<Result>{
 // Fail closed before mounting or if a second action tries to stack a dialog.
 // Never resume an unrelated action following a previous confirmation.
 if(typeof window==='undefined'||hosts===0||active)return Promise.resolve(kind==='prompt'?null:false);
 return new Promise(resolve=>{active={id:++nextId,kind,options,resolve};notify();});
}
export async function showConfirm(options:Options){return (await request('confirm',{...options,label:''}))===true;}
export async function showAlert(options:Options){await request('alert',{...options,label:''});}
export async function showPrompt(options:PromptOptions){const result=await request('prompt',options);return typeof result==='string'?result:null;}

function DialogSurface({item}:{item:Request}){
 const {options,kind}=item;
 const [value,setValue]=useState(options.defaultValue||'');
 const cancelRef=useRef<HTMLButtonElement>(null);
 const primaryRef=useRef<HTMLButtonElement>(null);
 const inputRef=useRef<HTMLInputElement>(null);
 const previousFocus=useRef<HTMLElement|null>(null);
 const tone=options.tone||'default';
 const destructive=tone==='destructive';
 const Icon=tone==='success'?CheckCircle2:destructive||tone==='warning'?AlertTriangle:kind==='prompt'?MessageSquareText:kind==='alert'?Info:ShieldQuestion;
 const valid=kind!=='prompt'||(!(options.required??true)||value.trim().length>0);
 const accept=()=>{if(valid)settle(item,kind==='prompt'?value:true);};
 const cancel=()=>settle(item,cancelled(item));
 return <Radix.Root open onOpenChange={open=>{if(!open)cancel();}}>
  <Radix.Portal>
   <Radix.Overlay className="fixed inset-0 z-[300] bg-slate-950/55 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0"/>
   <Radix.Content
    role={kind==='prompt'?'dialog':'alertdialog'}
    data-testid="app-dialog"
    className="fixed left-1/2 top-1/2 z-[301] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto max-h-[calc(100dvh-2rem)] rounded-2xl border bg-background p-5 shadow-2xl outline-none sm:p-6 data-[state=open]:animate-in data-[state=open]:zoom-in-95"
    onOpenAutoFocus={event=>{previousFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;event.preventDefault();(kind==='prompt'?inputRef.current:kind==='alert'?primaryRef.current:cancelRef.current)?.focus();}}
    onCloseAutoFocus={event=>{event.preventDefault();if(previousFocus.current?.isConnected)previousFocus.current.focus();}}
    onPointerDownOutside={event=>event.preventDefault()}
    onInteractOutside={event=>event.preventDefault()}
    onEscapeKeyDown={event=>{event.preventDefault();cancel();}}
   >
    <div className="flex items-start gap-3">
     <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl',destructive?'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300':tone==='warning'?'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300':tone==='success'?'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300':'bg-primary/10 text-primary')}><Icon className="h-5 w-5" aria-hidden="true"/></div>
     <div className="min-w-0 flex-1 space-y-2">
      <Radix.Title className="text-lg font-semibold leading-tight break-words">{options.title}</Radix.Title>
      <Radix.Description className="text-sm leading-relaxed text-muted-foreground whitespace-pre-wrap break-words">{options.description}</Radix.Description>
     </div>
    </div>
    <form className="mt-5 space-y-5" onSubmit={event=>{event.preventDefault();accept();}}>
     {kind==='prompt'&&<div className="space-y-2">
      <Label htmlFor={'app-dialog-input-'+item.id}>{options.label}</Label>
      <Input ref={inputRef} id={'app-dialog-input-'+item.id} value={value} placeholder={options.placeholder} maxLength={options.maxLength||1000} onChange={event=>setValue(event.target.value)} required={options.required??true} autoComplete="off"/>
     </div>}
     <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
      {kind!=='alert'&&<Button ref={cancelRef} type="button" variant="outline" onClick={cancel} className="h-11 sm:h-9">{options.cancelLabel||'Cancel'}</Button>}
      <Button ref={primaryRef} type="submit" variant={destructive?'destructive':'default'} disabled={!valid} className="h-11 sm:h-9">{options.confirmLabel||(kind==='alert'?'Done':kind==='prompt'?'Submit':'Confirm')}</Button>
     </div>
    </form>
   </Radix.Content>
  </Radix.Portal>
 </Radix.Root>;
}

export function AppDialogProvider({children}:{children:React.ReactNode}){
 const item=useSyncExternalStore(subscribe,snapshot,serverSnapshot);
 useEffect(()=>{
  hosts++;
  const dismiss=()=>{if(active)settle(active,cancelled(active));};
  window.addEventListener(AUTH_SESSION_EXPIRED_EVENT,dismiss);
  window.addEventListener('hashchange',dismiss);
  window.addEventListener('popstate',dismiss);
  return ()=>{hosts--;window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT,dismiss);window.removeEventListener('hashchange',dismiss);window.removeEventListener('popstate',dismiss);if(hosts===0)dismiss();};
 },[]);
 return <>{children}{item&&<DialogSurface key={item.id} item={item}/>}</>;
}
