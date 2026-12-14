/** Read-only owner review artifact. This is deliberately not an authorization
 * envelope. Neither the browser nor this parser can grant a customer license.
 */
import {createHash} from 'node:crypto';
import {parseRequestReceipt,type RequestReceipt} from './vendor-request-ledger';
import {prepareReviewedHandoff} from './vendor-reviewed-handoff';
import type {VendorCustomer} from './vendor-customer-registry';
import type {InspectionEndpoint} from './vendor-inspection-target';
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const sha=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(r:Record<string,unknown>,keys:string[])=>Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
type Endpoint=Pick<InspectionEndpoint,'customerId'|'host'|'port'|'database'>;
export function buildOwnerReviewArtifact(receipt:RequestReceipt,preview:unknown,customer:VendorCustomer,endpoint:Endpoint,observedAt:Date){
 const reviewed=prepareReviewedHandoff(receipt,preview,customer,endpoint,observedAt,15);
 return {version:2 as const,target:{hostname:customer.hostname,environment:customer.environment,databaseHost:endpoint.host,databasePort:endpoint.port,database:endpoint.database,companyId:customer.companyId},kind:'owner_transaction_preview' as const,requestId:receipt.id,customerId:customer.id,observedAt:observedAt.toISOString(),expiresAt:reviewed.payload.expiresAt,planDigest:reviewed.payload.planDigest,preview};
}
export function readOwnerReviewArtifact(raw:unknown,receiptInput:unknown,customer:VendorCustomer,endpoint:Endpoint,now=new Date()){
 const receipt=parseRequestReceipt(receiptInput);
 if(!record(raw)||!exact(raw,['version','target','kind','requestId','customerId','observedAt','expiresAt','planDigest','preview'])||raw.version!==2||raw.kind!=='owner_transaction_preview'||raw.requestId!==receipt.id||raw.customerId!==customer.id||!iso(raw.observedAt)||!iso(raw.expiresAt)||!sha(raw.planDigest)||!Number.isFinite(now.getTime())||Date.parse(raw.observedAt)>now.getTime()||Date.parse(raw.expiresAt)<=now.getTime())throw new Error('Current exact transaction preview required');
 const verified=buildOwnerReviewArtifact(receipt,raw.preview,customer,endpoint,new Date(raw.observedAt));
 if(JSON.stringify(verified.target)!==JSON.stringify(raw.target)||verified.planDigest!==raw.planDigest||verified.expiresAt!==raw.expiresAt)throw new Error('Reviewed transaction evidence mismatch');
 // Only project the fields needed for the owner to understand the transaction.
 // The full internal preview stays in independently controlled storage.
 const preview=verified.preview as {entries:Record<string,unknown>[]};
 const modules=preview.entries.map(e=>{
  if(!record(e.before)||!record(e.next)||typeof e.code!=='string'||typeof e.before.isSystemLicensed!=='boolean'||typeof e.next.isSystemLicensed!=='boolean'||!Array.isArray(e.before.companyModules)||e.before.companyModules.length>1||!['grant','revoke','preserve'].includes(String(e.companyLicense)))throw new Error('Incomplete transaction preview');
  const c=e.before.companyModules[0];
  if(c!==undefined&&(!record(c)||typeof c.isEnabled!=='boolean'||typeof c.isActive!=='boolean'))throw new Error('Invalid company entitlement preview');
  const safeDate=(v:unknown)=>{if(v!==null&&!iso(v))throw new Error('Invalid preview date');return v;};
  return {code:e.code,currentLicensed:e.before.isSystemLicensed,currentActivated:c?.isEnabled===true,currentFrom:safeDate(e.before.validFrom),currentUntil:safeDate(e.before.validUntil),nextLicensed:e.next.isSystemLicensed,nextFrom:safeDate(e.next.validFrom),nextUntil:safeDate(e.next.validUntil),companyLicense:String(e.companyLicense),nextActivated:e.companyLicense==='preserve'&&c?.isEnabled===true};
 });
 return {kind:verified.kind,requestId:verified.requestId,customerId:verified.customerId,observedAt:verified.observedAt,expiresAt:verified.expiresAt,planDigest:verified.planDigest,reviewFingerprint:createHash('sha256').update('iassetspro-owner-transaction-preview-v2\n'+JSON.stringify(verified)).digest('hex'),modules};
}
export type OwnerTransactionReview=ReturnType<typeof readOwnerReviewArtifact>;
