'use client';
import {useEffect,useRef,useState} from 'react';

type Answer={text:string;citations:{title:string;uri:string}[];searchSuggestionsHtml:string};
/** Preserve the provider's required suggestion widget without granting executable
 * HTML, document-wide CSS, external resources or non-Google navigation.
 * Fail closed if the supplied markup cannot be rendered intact and safely. */
export function safeSuggestionFragment(html:string):DocumentFragment|null{
 if(!html||html.length>128000)return null;
 const template=document.createElement('template');template.innerHTML=html;
 const allowed=new Set(['div','span','style','a','svg','path','g','circle','rect','title','defs','lineargradient','stop','polygon','polyline','line','ellipse']);
 const attrs=new Set(['id','class','style','href','target','rel','title','role','aria-label','aria-hidden','tabindex','xmlns','viewbox','width','height','d','fill','fill-rule','clip-rule','stroke','stroke-width','stroke-linecap','stroke-linejoin','opacity','transform','x','y','x1','y1','x2','y2','cx','cy','r','rx','ry','points','offset','stop-color','stop-opacity','focusable','version','preserveaspectratio']);
 const safeCSS=(value:string)=>!(/url\s*\(|@import|expression\s*\(|javascript:|behavior\s*:|-moz-binding|\\/i.test(value));
 let links=0;
 for(const node of Array.from(template.content.querySelectorAll('*'))){
  const tag=node.localName.toLowerCase();
  if(!allowed.has(tag))return null;
  if(tag==='style'&&!safeCSS(node.textContent||''))return null;
  for(const attr of Array.from(node.attributes)){
   const name=attr.name.toLowerCase();
   if(!attrs.has(name)||name.startsWith('on'))return null;
   if(name==='style'&&!safeCSS(attr.value))return null;
   if(name!=='href'&&name!=='style'&&/url\s*\(|javascript:|data:/i.test(attr.value))return null;
   if(name==='href'){
    if(tag!=='a')return null;
    try{const u=new URL(attr.value);if(u.protocol!=='https:'||u.username||u.password||!(u.hostname==='google.com'||u.hostname==='www.google.com'))return null;}catch{return null;}
    links++;
   }
   if(name==='target'&&!['_blank','_self'].includes(attr.value))return null;
  }
 }
 return links>0?template.content:null;
}
export function GoogleGroundedAnswer({answer}:{answer:Answer}){
 const host=useRef<HTMLDivElement>(null),[ready,setReady]=useState(false),[failed,setFailed]=useState(false);
 useEffect(()=>{
  setReady(false);setFailed(false);
  if(!host.current)return;
  const root=host.current.shadowRoot||host.current.attachShadow({mode:'open'});
  root.replaceChildren();
  const fragment=safeSuggestionFragment(answer.searchSuggestionsHtml);
  if(!fragment){setFailed(true);return;}
  root.appendChild(fragment);setReady(true);
  return ()=>root.replaceChildren();
 },[answer]);
 return <section aria-label="Google grounded engineering research" className="min-w-0 space-y-2 rounded border p-3 text-xs">
  {ready&&<><p className="font-medium">Google Search grounded response</p><p className="whitespace-pre-wrap break-words">{answer.text}</p>
   <div className="space-y-1">{answer.citations.map((source,i)=>{
    let safe=false;try{const u=new URL(source.uri);safe=u.protocol==='https:'&&!u.username&&!u.password;}catch{}
    return safe?<p key={i}><a href={source.uri} target="_blank" rel="noopener noreferrer" className="break-words underline">{source.title}</a></p>:null;
   })}</div></>}
  <div ref={host} className="min-w-0 overflow-x-auto" hidden={!ready}/>
  {failed&&<p role="alert">The provider suggestion widget could not be displayed safely. Use the manual supplier search or local engineering documents instead. Grounded results were not retained.</p>}
 </section>;
}
