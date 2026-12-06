import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto';
import { parseVendorManifest } from './vendor-entitlement-plan';
import { parseRequestReceipt } from './vendor-request-ledger';
import type { VendorCustomer } from './vendor-customer-registry';

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const b64=(v:unknown,size:number):v is string=>typeof v==='string'&&v.length<1024&&Buffer.from(v,'base64').length===size&&Buffer.from(v,'base64').toString('base64')===v;
export type ApprovalAuthority={id:string;role:'requester'|'approver';key:KeyObject;customers:Record<string,string>};
export function parseApprovalAuthorities(raw:unknown):ApprovalAuthority[]{
 if(!object(raw)||!exact(raw,['version','authorities'])||raw.version!==1||!Array.isArray(raw.authorities)||raw.authorities.length<2||raw.authorities.length>100)throw new Error('Invalid authority registry');
 const ids=new Set<string>(),keys=new Set<string>();
 return raw.authorities.map((r:unknown)=>{
  if(!object(r)||!exact(r,['id','role','publicKey','customers'])||!id(r.id)||!(r.role==='requester'||r.role==='approver')||!b64(r.publicKey,44)||!object(r.customers)||Object.keys(r.customers).length<1||Object.keys(r.customers).length>1000||!Object.entries(r.customers).every(([k,v])=>id(k)&&id(v)))throw new Error('Invalid approval authority');
  const key=createPublicKey({key:Buffer.from(r.publicKey,'base64'),format:'der',type:'spki'});
  if(key.asymmetricKeyType!=='ed25519')throw new Error('Ed25519 key required');
  const fingerprint=createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('hex');
  if(ids.has(r.id)||keys.has(fingerprint))throw new Error('Duplicate authority or key');ids.add(r.id);keys.add(fingerprint);
  return {id:r.id,role:r.role,key,customers:r.customers as Record<string,string>};
 });
}
export function parseApprovalPayload(raw:unknown){
 if(!object(raw)||!exact(raw,['version','customerId','environment','hostname','databaseHost','databasePort','manifest','planDigest','issuedAt','expiresAt',...(raw.version===2?['requestId']:[])])||!(raw.version===1||raw.version===2)||raw.version===2&&!hash(raw.requestId)||!id(raw.customerId)||!(raw.environment==='production'||raw.environment==='staging')||typeof raw.hostname!=='string'||!/^[a-z0-9][a-z0-9.-]{0,252}$/.test(raw.hostname)||typeof raw.databaseHost!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(raw.databaseHost)||typeof raw.databasePort!=='number'||!Number.isInteger(raw.databasePort)||raw.databasePort<1||raw.databasePort>65535||!hash(raw.planDigest)||!date(raw.issuedAt)||!date(raw.expiresAt))throw new Error('Invalid approval payload');
 const manifest=parseVendorManifest(raw.manifest);
 if(Date.parse(raw.expiresAt)<=Date.parse(raw.issuedAt)||Date.parse(raw.expiresAt)-Date.parse(raw.issuedAt)>86400000)throw new Error('Invalid approval lifetime');
 return {version:raw.version,...(raw.version===2?{requestId:raw.requestId as string}:{}),customerId:raw.customerId,environment:raw.environment,hostname:raw.hostname,databaseHost:raw.databaseHost.toLowerCase(),databasePort:raw.databasePort,manifest,planDigest:raw.planDigest,issuedAt:raw.issuedAt,expiresAt:raw.expiresAt};
}
export function approvalSigningBytes(raw:unknown){const parsed=parseApprovalPayload(raw);return Buffer.from('iassetspro-vendor-license-approval-v'+parsed.version+'\n'+JSON.stringify(parsed),'utf8');}
export function verifyVendorLicenseApproval(raw:unknown,authorities:ApprovalAuthority[],customer:VendorCustomer,connection:{host:string;port:number;database:string},now:Date,receiptInput?:unknown){
 if(!object(raw)||!exact(raw,['payload','signatures'])||!Array.isArray(raw.signatures)||raw.signatures.length!==2)throw new Error('Two approvals required');
 const p=parseApprovalPayload(raw.payload);
 if(!Number.isFinite(now.getTime())||now.getTime()<Date.parse(p.issuedAt)||now.getTime()>=Date.parse(p.expiresAt))throw new Error('Approval outside validity');
 if(customer.profile!=='full'||p.customerId!==customer.id||p.environment!==customer.environment||p.hostname!==customer.hostname||p.manifest.companyId!==customer.companyId||p.manifest.database!==customer.database||p.manifest.database!==connection.database||p.databaseHost!==connection.host.toLowerCase()||p.databasePort!==connection.port)throw new Error('Approval target mismatch');
 const receipt=p.version===2?parseRequestReceipt(receiptInput):undefined;
 if(receipt&&(receipt.id!==p.requestId||receipt.draft.customerId!==p.customerId||receipt.draft.environment!==p.environment||JSON.stringify(parseVendorManifest(receipt.draft.manifest))!==JSON.stringify(p.manifest)||Date.parse(receipt.createdAt)>Date.parse(p.issuedAt)))throw new Error('Signed approval does not match request receipt');
 if(p.version===1&&receiptInput!==undefined)throw new Error('Legacy approval cannot authorize a receipt');
 const bytes=approvalSigningBytes(raw.payload),seen=new Set<string>(),roles=new Set<string>();
 for(const s of raw.signatures){
  if(!object(s)||!exact(s,['operatorId','signature'])||!id(s.operatorId)||!b64(s.signature,64)||seen.has(s.operatorId))throw new Error('Invalid or duplicate approval signature');
  const a=authorities.find(x=>x.id===s.operatorId);
  if(!a||!Object.hasOwn(a.customers,customer.id)||roles.has(a.role)||!verify(null,bytes,a.key,Buffer.from(s.signature,'base64'))||(a.role==='requester'&&(a.customers[customer.id]!==p.manifest.actorId||receipt&&a.id!==receipt.draft.requestedBy)))throw new Error('Unauthorized or invalid approval');
  seen.add(a.id);roles.add(a.role);
 }
 if(!roles.has('requester')||!roles.has('approver'))throw new Error('Independent requester and approver required');
 return {manifest:p.manifest,digest:p.planDigest,operators:[...seen].sort(),expiresAt:p.expiresAt,...(receipt?{requestId:receipt.id}:{}),approvalFingerprint:createHash('sha256').update(bytes).digest('hex')};
}
