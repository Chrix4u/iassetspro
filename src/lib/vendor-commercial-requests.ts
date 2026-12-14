/** Private unsigned proposals. Stored records never authorize an append or payment. */
import {createHash,randomUUID} from 'node:crypto';
import {closeSync,constants,fsyncSync,fstatSync,linkSync,lstatSync,openSync,readSync,readdirSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {mayPrepareCatalog,mayPrepareCommercialRequest} from './vendor-commercial-draft';
import {prepareCommercialAppend} from './vendor-commercial-append';
import type {CommercialEvent} from './vendor-commercial-journal';
import type {VendorConsoleOperator} from './vendor-console-operators';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const sha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const id=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s);
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const iso=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
function parseDraft(raw:unknown){
 if(!record(raw)||Object.keys(raw).length!==4||!id(raw.requestedBy)||!id(raw.requestReference)||!record(raw.event)||!sha(raw.observedReviewDigest))throw new Error('Exact unsigned commercial request required');
 const e=raw.event;
 const fields:Record<string,string[]>={price:['packageId','priceId','currency','amount','modules'],subscription:['customerId','subscriptionId','priceId','startsAt','endsAt'],invoice:['customerId','subscriptionId','invoiceId','dueAt'],payment:['customerId','invoiceId','reference','currency','amount'],refund:['customerId','invoiceId','paymentReference','reference','currency','amount']};
 if(typeof e.kind!=='string'||!Object.hasOwn(fields,e.kind)||!id(e.id)||!iso(e.at)||e.actor!==raw.requestedBy||Object.keys(e).length!==4+fields[e.kind].length||!fields[e.kind].every(k=>Object.hasOwn(e,k)))throw new Error('Exact event required');
 if(e.kind!=='price'&&!id(e.customerId))throw new Error('Customer scope required');
 return {requestedBy:raw.requestedBy,requestReference:raw.requestReference,event:e as CommercialEvent,observedReviewDigest:raw.observedReviewDigest};
}
type Draft=ReturnType<typeof parseDraft>;
export type CommercialRequest={version:1;id:string;status:'unsigned';draft:Draft};
function key(draft:Draft){return hash('iassetspro-commercial-request-v1\n'+JSON.stringify(draft));}
export function parseCommercialRequest(raw:unknown):CommercialRequest{
 if(!record(raw)||Object.keys(raw).length!==4||raw.version!==1||raw.status!=='unsigned'||!sha(raw.id))throw new Error('Invalid commercial receipt');
 const draft=parseDraft(raw.draft);if(key(draft)!==raw.id)throw new Error('Commercial receipt mismatch');
 return {version:1,id:raw.id,status:'unsigned',draft};
}
export function canReadCommercialRequest(r:CommercialRequest,o:VendorConsoleOperator,customers:ReadonlySet<string>){
 const e=r.draft.event;
 return r.draft.requestedBy===o.id&&(e.kind==='price'?mayPrepareCatalog(o):customers.has(e.customerId)&&mayPrepareCommercialRequest(o,e.customerId));
}
export function reviewCommercialRequest(r:CommercialRequest,journal:unknown,customers:ReadonlySet<string>,now=new Date()){
 try{
  const result=prepareCommercialAppend(Buffer.from(JSON.stringify(journal,null,2)+'\n'),r.draft.event,customers,r.draft.requestedBy,r.draft.requestReference,now);
  return {status:result.review.reviewDigest===r.draft.observedReviewDigest?'unchanged' as const:'changed' as const,impact:result.impact,reviewDigest:result.review.reviewDigest};
 }catch{return {status:'unavailable' as const,impact:null,reviewDigest:null};}
}
export function createCommercialRequestRegister(root:string,uid:number){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private commercial request register required');};
 const names=()=>{check();const n=readdirSync(root);if(n.length>1000)throw new Error('Commercial request capacity requires review');return n.filter(x=>/^[a-f0-9]{64}\.json$/.test(x));};
 const read=(k:string)=>{if(!sha(k))throw new Error('Exact request required');check();const fd=openSync(join(root,k+'.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||s.nlink!==1||(s.mode&0o7777)!==0o600||s.size<1||s.size>65536)throw new Error('Invalid commercial record');const b=Buffer.alloc(s.size);let n=0;while(n<b.length){const c=readSync(fd,b,n,b.length-n,null);if(!c)throw new Error('Incomplete commercial record');n+=c;}const end=fstatSync(fd);if(readSync(fd,Buffer.alloc(1),0,1,null)!==0||end.size!==s.size||end.mtimeMs!==s.mtimeMs||end.ctimeMs!==s.ctimeMs)throw new Error('Commercial record changed');const r=parseCommercialRequest(JSON.parse(b.toString('utf8')));if(r.id!==k)throw new Error('Commercial filename mismatch');return r;}finally{closeSync(fd);}};
 check();
 return {
  submit(raw:{requestedBy:string;requestReference:string;event:CommercialEvent},journal:unknown,customers:ReadonlySet<string>,operator:VendorConsoleOperator,now=new Date()){
   const prepared=prepareCommercialAppend(Buffer.from(JSON.stringify(journal,null,2)+'\n'),raw.event,customers,operator.id,raw.requestReference,now);
   const draft=parseDraft({requestedBy:raw.requestedBy,requestReference:raw.requestReference,event:raw.event,observedReviewDigest:prepared.review.reviewDigest});
   const r:CommercialRequest={version:1,id:key(draft),status:'unsigned',draft};
   if(!canReadCommercialRequest(r,operator,customers))throw new Error('Commercial requester scope required');
   const entries=names();if(entries.includes(r.id+'.json'))return read(r.id);if(entries.length>=1000)throw new Error('Commercial request capacity requires review');
   const data=JSON.stringify(r);if(Buffer.byteLength(data)>65536)throw new Error('Commercial request too large');
   const tmp=join(root,'.pending-'+randomUUID()),fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}try{linkSync(tmp,join(root,r.id+'.json'));}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}}finally{unlinkSync(tmp);}
   const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(dir);}finally{closeSync(dir);}
   return read(r.id);
  },
  list(operator:VendorConsoleOperator,customers:ReadonlySet<string>){return names().map(n=>read(n.slice(0,-5))).filter(r=>canReadCommercialRequest(r,operator,customers)).sort((a,b)=>b.draft.event.at.localeCompare(a.draft.event.at)||a.id.localeCompare(b.id));},
  get(k:string,operator:VendorConsoleOperator,customers:ReadonlySet<string>){if(!sha(k))return null;try{const r=read(k);return canReadCommercialRequest(r,operator,customers)?r:null;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}}
 };
}
export type CommercialRequestRegister=ReturnType<typeof createCommercialRequestRegister>;
