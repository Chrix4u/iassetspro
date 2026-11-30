/** Source candidates are search results, never certified OEM files. */
export type SourceCandidate={title:string;url:string;host:string;snippet:string;published:string|null;kind:'manual'|'cad'|'drawing'|'image'|'reference';identityMatch:boolean};
export type LocalEngineeringSource={id:string;title:string;documentNumber:string;revision:string;status:string;category:string;hasFile:boolean};
export type AcquiredSource={id:string;filename:string;format:string;size:number;sha256:string;sourceUrl:string|null;revision:string;authorization:string;acquiredAt:string;method:'upload'|'public-download';identityScope?:'model_candidate'|'installed_identity_recorded'};
export type EngineeringSources={provider:'zai'|'gemini'|'unconfigured';searchStatus:'not-requested'|'complete'|'unavailable'|'limited';candidates:SourceCandidate[];draftCandidates?:SourceCandidate[];documents:LocalEngineeringSource[];files:AcquiredSource[];note:string;groundedAnswer?:{text:string;citations:{title:string;uri:string}[];searchSuggestionsHtml:string}};
export type ReferenceMarker={componentId:string;x:number;y:number};
export const MAX_SOURCE_BYTES=25*1024*1024;
export const SOURCE_EXTENSIONS=['pdf','step','stp','iges','igs','brep','glb','png','jpg','jpeg','webp'] as const;
export type SourceExtension=typeof SOURCE_EXTENSIONS[number];
export function isImageSource(format:string){return ['png','jpg','jpeg','webp'].includes(format);}
const clean=(x:unknown,max:number)=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
/** Never send asset tag, site, serial, user or internal documents to the web search provider. */
export function engineeringSearchQuery(manufacturer:string|null,model:string|null){
 const make=clean(manufacturer,120),type=clean(model,120);
 if(!make||!type)return null;
 return [make,type,'manufacturer official manual spare parts catalogue engineering drawing product photograph STEP CAD'].join(' ');
}
export function safeSourceUrl(raw:unknown):URL|null{
 if(typeof raw!=='string'||raw.length>2048)return null;
 try{
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.search||!/^([a-z0-9-]+\.)+[a-z]{2,63}$/i.test(u.hostname)||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal'))return null;
  return u;
 }catch{return null;}
}
export function sourceExtension(name:string):SourceExtension|null{
 if(!name.includes('.'))return null;
 const extension=name.split('.').at(-1)?.toLowerCase();
 return (SOURCE_EXTENSIONS as readonly string[]).includes(extension||'')?extension as SourceExtension:null;
}
export function normalizeSourceResults(raw:unknown,manufacturer:string|null,model:string|null):SourceCandidate[]{
 if(!raw||typeof raw!=='object'||!('search_result' in raw)||!Array.isArray(raw.search_result))throw Error('Provider did not return structured search results');
 const result:SourceCandidate[]=[],seen=new Set<string>();
 const terms=[clean(manufacturer,120).toLowerCase(),clean(model,120).toLowerCase()].filter(Boolean);
 for(const item of raw.search_result.slice(0,30)){
  if(!item||typeof item!=='object')continue;
  const url=safeSourceUrl(item.link),title=clean(item.title,240);
  if(!url||!title||seen.has(url.href))continue;
  seen.add(url.href);
  const snippet=clean(item.content,500);
  const text=[title,snippet,url.hostname,url.pathname].join(' ').toLowerCase();
  const ext=sourceExtension(url.pathname);
  const kind=ext&&isImageSource(ext)?'image':ext&&ext!=='pdf'?'cad':/\b(step|iges|cad|3d model)\b/i.test(text)?'cad':/\b(drawing|exploded|diagram|schematic)\b/i.test(text)?'drawing':ext==='pdf'||/\b(manual|catalogue|catalog|datasheet|instructions)\b/i.test(text)?'manual':/\b(photo|photograph|product image)\b/i.test(text)?'image':'reference';
  result.push({title,url:url.href,host:url.hostname,snippet,published:clean(item.publish_date,40)||null,kind,identityMatch:terms.length===2&&terms.every(term=>text.includes(term))});
 }
 return result.sort((a,b)=>Number(b.identityMatch)-Number(a.identityMatch)).slice(0,12);
}
/** Raw engineering file intake, not a CAD parser or safety certification. */
export function validateSourceFilename(raw:unknown):{filename:string;format:SourceExtension}{
 if(typeof raw!=='string'||raw.length>160||! /^[A-Za-z0-9][A-Za-z0-9_. -]{0,159}$/.test(raw)||raw.includes('..'))throw Error('Use a safe original filename with a supported extension');
 const format=sourceExtension(raw);
 if(!format)throw Error('Only PDF, STEP, IGES, BREP, self-contained GLB or PNG/JPEG/WebP engineering references are supported');
 return {filename:raw,format};
}
export function validateSourceBytes(bytes:Uint8Array,format:SourceExtension){
 if(bytes.length<20||bytes.length>MAX_SOURCE_BYTES)throw Error('Engineering source must be between 20 bytes and 25 MB');
 if(isImageSource(format)){
  const png=bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10;
  const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  const webp=String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WEBP';
  if(bytes.length>10*1024*1024||!(format==='png'?png:format==='webp'?webp:jpeg))throw Error('Image bytes do not match the supported format or exceed 10 MB');
  return;
 }
 const head=new TextDecoder().decode(bytes.subarray(0,4096));
 if(format==='pdf'&& !head.startsWith('%PDF-'))throw Error('Not a PDF document');
 if((format==='step'||format==='stp')&&!head.trimStart().startsWith('ISO-10303-21;'))throw Error('Not a STEP source');
 if((format==='iges'||format==='igs')&&!head.split(/\r?\n/).slice(0,12).some(line=>line.length>=73&&/[SG]/.test(line[72])))throw Error('Not a recognizable IGES source');
 if(format==='brep'&&!/DBRep_DrawableShape|CASCADE Topology/i.test(head))throw Error('Not a recognizable BREP source');
 if(format==='glb'&&!(bytes[0]===0x67&&bytes[1]===0x6c&&bytes[2]===0x54&&bytes[3]===0x46))throw Error('Not a GLB source');
}
export function validateAcquisitionNotes(revision:unknown,authorization:unknown){
 const rev=clean(revision,140),note=clean(authorization,2000);
 if(rev.length<2||note.length<12)throw Error('Record the exact drawing revision and authorization to retain the source');
 return {revision:rev,authorization:note};
}
