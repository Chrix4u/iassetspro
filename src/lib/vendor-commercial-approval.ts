import {createHash,createPublicKey,verify,type KeyObject} from 'node:crypto';
import type {CommercialAppendReview} from './vendor-commercial-append';
import type {CommercialEvent} from './vendor-commercial-journal';
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const scope=(v:unknown):v is string=>typeof v==='string'&&(v==='catalog'||/^customer:[A-Za-z0-9_-]{1,63}$/.test(v));
const b64=(v:unknown,size:number):v is string=>typeof v==='string'&&v.length<1024&&Buffer.from(v,'base64').length===size&&Buffer.from(v,'base64').toString('base64')===v;
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
type Authority={id:string;role:'requester'|'approver';key:KeyObject;scopes:string[]};
export function parseCommercialAuthorities(raw:unknown){
 if(!object(raw)||!exact(raw,['version','ledgerId','authorities'])||raw.version!==1||!id(raw.ledgerId)||!Array.isArray(raw.authorities)||raw.authorities.length<2||raw.authorities.length>100)throw new Error('Invalid commercial authority registry');
 const ids=new Set<string>(),keys=new Set<string>();
 const authorities:Authority[]=raw.authorities.map((a:unknown)=>{
  if(!object(a)||!exact(a,['id','role','publicKey','scopes'])||!id(a.id)||!(a.role==='requester'||a.role==='approver')||!b64(a.publicKey,44)||!Array.isArray(a.scopes)||!a.scopes.length||a.scopes.length>1000||!a.scopes.every(scope)||new Set(a.scopes).size!==a.scopes.length)throw new Error('Invalid commercial authority');
  const key=createPublicKey({key:Buffer.from(a.publicKey,'base64'),format:'der',type:'spki'});
  const fingerprint=createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('hex');
  if(key.asymmetricKeyType!=='ed25519'||ids.has(a.id)||keys.has(fingerprint))throw new Error('Distinct Ed25519 authorities required');
  ids.add(a.id);keys.add(fingerprint);
  return {id:a.id,role:a.role,key,scopes:a.scopes as string[]};
 });
 if(!authorities.some(a=>a.role==='requester')||!authorities.some(a=>a.role==='approver'))throw new Error('Independent commercial authorities required');
 return {ledgerId:raw.ledgerId,authorities};
}
export function commercialApprovalContext(registry:Buffer,authorityRegistry:Buffer,evidence?:Buffer){
 const h=createHash('sha256').update(evidence===undefined?'iassetspro-commercial-context-v1\n':'iassetspro-commercial-payment-context-v1\n').update(createHash('sha256').update(registry).digest()).update(createHash('sha256').update(authorityRegistry).digest());
 if(evidence!==undefined)h.update(createHash('sha256').update(evidence).digest());
 return h.digest('hex');
}
export function commercialEventScope(event:CommercialEvent){return event.kind==='price'?'catalog':'customer:'+event.customerId;}
export function parseCommercialApprovalPayload(raw:unknown){
 if(!object(raw)||!exact(raw,['version','ledgerId','contextSha256','reviewDigest','scope','actor','issuedAt','expiresAt'])||raw.version!==1||!id(raw.ledgerId)||!sha(raw.contextSha256)||!sha(raw.reviewDigest)||!scope(raw.scope)||!id(raw.actor)||!date(raw.issuedAt)||!date(raw.expiresAt)||Date.parse(raw.expiresAt)<=Date.parse(raw.issuedAt)||Date.parse(raw.expiresAt)-Date.parse(raw.issuedAt)>86400000)throw new Error('Invalid commercial approval payload');
 return {version:1 as const,ledgerId:raw.ledgerId,contextSha256:raw.contextSha256,reviewDigest:raw.reviewDigest,scope:raw.scope,actor:raw.actor,issuedAt:raw.issuedAt,expiresAt:raw.expiresAt};
}
export function commercialApprovalSigningBytes(raw:unknown){return Buffer.from('iassetspro-commercial-approval-v1\n'+JSON.stringify(parseCommercialApprovalPayload(raw)));}
export function verifyCommercialApproval(raw:unknown,registry:ReturnType<typeof parseCommercialAuthorities>,contextSha256:string,review:CommercialAppendReview,event:CommercialEvent,now:Date){
 if(!object(raw)||!exact(raw,['payload','signatures'])||!Array.isArray(raw.signatures)||raw.signatures.length!==2)throw new Error('Two commercial signatures required');
 const p=parseCommercialApprovalPayload(raw.payload),t=now.getTime();
 if(!Number.isFinite(t)||t<Date.parse(p.issuedAt)||t>=Date.parse(p.expiresAt)||p.ledgerId!==registry.ledgerId||p.contextSha256!==contextSha256||p.reviewDigest!==review.reviewDigest||p.actor!==review.actor||p.actor!==event.actor||p.scope!==commercialEventScope(event))throw new Error('Commercial approval does not match current review');
 const bytes=commercialApprovalSigningBytes(p),seen=new Set<string>(),roles=new Set<string>();
 for(const s of raw.signatures){
  if(!object(s)||!exact(s,['operatorId','signature'])||!id(s.operatorId)||!b64(s.signature,64)||seen.has(s.operatorId))throw new Error('Invalid commercial signature');
  const a=registry.authorities.find(x=>x.id===s.operatorId);
  if(!a||!a.scopes.includes(p.scope)||roles.has(a.role)||a.role==='requester'&&a.id!==p.actor||!verify(null,bytes,a.key,Buffer.from(s.signature,'base64')))throw new Error('Commercial authority or signature refused');
  seen.add(a.id);roles.add(a.role);
 }
 if(!roles.has('requester')||!roles.has('approver'))throw new Error('Independent requester and approver required');
 return {approvalFingerprint:createHash('sha256').update(bytes).digest('hex'),operators:[...seen].sort(),expiresAt:p.expiresAt};
}
