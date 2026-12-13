import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fsyncSync, fstatSync, linkSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { parseVendorManifest } from './vendor-entitlement-plan';
import type { VendorCustomer } from './vendor-customer-registry';
import { canInspectCustomer, type VendorConsoleOperator } from './vendor-console-operators';

const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,63}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(o:Record<string,unknown>,keys:string[])=>Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function normalizeDraft(raw:unknown){
 if(!object(raw)||!exact(raw,['draftOnly','customerId','environment','requestedBy','manifest'])||raw.draftOnly!==true||!id(raw.customerId)||!id(raw.requestedBy)||!(raw.environment==='production'||raw.environment==='staging'))throw new Error('Invalid unsigned request');
 const m=parseVendorManifest(raw.manifest);
 const changes=m.changes.map(c=>c.action==='revoke'?{code:c.code,action:c.action}:{code:c.code,action:c.action,validFrom:c.validFrom,validUntil:c.validUntil});
 return {draftOnly:true as const,customerId:raw.customerId,environment:raw.environment,requestedBy:raw.requestedBy,manifest:{database:m.database,companyId:m.companyId,actorId:m.actorId,reference:m.reference,changes}};
}
export type RequestReceipt={version:1;id:string;createdAt:string;status:'unsigned';draft:ReturnType<typeof normalizeDraft>};
const requestId=(draft:ReturnType<typeof normalizeDraft>)=>createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex');
export function parseRequestReceipt(raw:unknown):RequestReceipt{
 if(!object(raw)||!exact(raw,['version','id','createdAt','status','draft'])||raw.version!==1||raw.status!=='unsigned'||!hash(raw.id)||typeof raw.createdAt!=='string'||!Number.isFinite(Date.parse(raw.createdAt))||new Date(raw.createdAt).toISOString()!==raw.createdAt)throw new Error('Invalid request receipt');
 const draft=normalizeDraft(raw.draft);if(requestId(draft)!==raw.id)throw new Error('Request receipt content mismatch');
 return {version:1,id:raw.id,createdAt:raw.createdAt,status:'unsigned',draft};
}
export function canReadRequest(receipt:RequestReceipt,customer:VendorCustomer,operator:VendorConsoleOperator){
 const d=receipt.draft;
 return canInspectCustomer(operator,customer.id)&&d.customerId===customer.id&&d.environment===customer.environment&&d.manifest.database===customer.database&&d.manifest.companyId===customer.companyId&&(d.requestedBy===operator.id&&Object.hasOwn(operator.requesterActors??{},customer.id)&&operator.requesterActors?.[customer.id]===d.manifest.actorId||operator.reviewCustomers?.includes(customer.id)===true);
}
export function createRequestLedger(root:string,uid:number){
 const check=()=>{const stat=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!stat.isDirectory()||stat.uid!==uid||(stat.mode&0o077)!==0)throw new Error('Private request directory required');};
 const names=()=>{check();const entries=readdirSync(root);if(entries.length>5000)throw new Error('Request register capacity requires operator review');return entries.filter(n=>/^[a-f0-9]{64}\.json$/.test(n));};
 const read=(key:string)=>{if(!hash(key))throw new Error('Invalid request ID');check();const fd=openSync(join(root,key+'.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||(s.mode&0o077)!==0||s.size>65536)throw new Error('Invalid private request file');const receipt=parseRequestReceipt(JSON.parse(readFileSync(fd,'utf8')));if(receipt.id!==key)throw new Error('Request filename mismatch');return receipt;}finally{closeSync(fd);}};
 check();
 return {
  submit(raw:unknown):RequestReceipt{
   const draft=normalizeDraft(raw),key=requestId(draft);const entries=names();if(entries.includes(key+'.json'))return read(key);if(entries.length>=5000)throw new Error('Request register capacity requires operator review');
   const receipt:RequestReceipt={version:1,id:key,createdAt:new Date().toISOString(),status:'unsigned',draft};
   const data=JSON.stringify(receipt);if(Buffer.byteLength(data)>65536)throw new Error('Request too large');
   const tmp=join(root,'.pending-'+randomUUID());const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{try{writeFileSync(fd,data,'utf8');fsyncSync(fd);}finally{closeSync(fd);}try{linkSync(tmp,join(root,key+'.json'));}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}}
   finally{unlinkSync(tmp);}
   const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(dir);}finally{closeSync(dir);}
   return read(key);
  },
  list(customer:VendorCustomer,operator:VendorConsoleOperator){return names().map(n=>read(n.slice(0,-5))).filter(r=>canReadRequest(r,customer,operator)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));},
  listForCustomers(customers:readonly VendorCustomer[],operator:VendorConsoleOperator){const map=new Map(customers.map(c=>[c.id,c]));return names().map(n=>read(n.slice(0,-5))).filter(r=>{const c=map.get(r.draft.customerId);return !!c&&canReadRequest(r,c,operator);}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id));},
  get(key:string,customer:VendorCustomer,operator:VendorConsoleOperator){if(!hash(key))return null;let r:RequestReceipt;try{r=read(key);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}return canReadRequest(r,customer,operator)?r:null;},
 };
}
export type RequestLedger=ReturnType<typeof createRequestLedger>;
