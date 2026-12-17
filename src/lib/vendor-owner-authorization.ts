/** Independent authorization-broker evidence. No password, TOTP secret,
 * signing key, session cookie or customer write connection belongs here.
 * A valid signature is necessary; the reviewed worker policy, current owner
 * scope, exact preview and recovery/fence checks are separate requirements.
 */
import {createHash,createPublicKey,verify,type KeyObject} from 'node:crypto';
import {parseRequestReceipt} from './vendor-request-ledger';
import {parseVendorManifest} from './vendor-entitlement-plan';
import {readOwnerReviewArtifact} from './vendor-owner-review';
import type {VendorCustomer} from './vendor-customer-registry';
import type {InspectionEndpoint} from './vendor-inspection-target';
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const iso=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const b64=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length<=256&&Buffer.from(v,'base64').length===n&&Buffer.from(v,'base64').toString('base64')===v;
export type OwnerAuthorizationPolicy={brokerId:string;key:KeyObject;revision:string;ownerId:string;credentialRevision:string;customers:Record<string,string>};
export function parseOwnerAuthorizationPolicy(raw:unknown):OwnerAuthorizationPolicy{
 if(!record(raw)||!exact(raw,['version','brokerId','publicKey','revision','ownerId','credentialRevision','customers'])||raw.version!==1||!id(raw.brokerId)||!b64(raw.publicKey,44)||!sha(raw.revision)||!id(raw.ownerId)||!sha(raw.credentialRevision)||!record(raw.customers)||Object.keys(raw.customers).length<1||Object.keys(raw.customers).length>1000||!Object.entries(raw.customers).every(([k,v])=>id(k)&&id(v)))throw new Error('Explicit independently reviewed owner authorization policy required');
 const key=createPublicKey({key:Buffer.from(raw.publicKey,'base64'),format:'der',type:'spki'});
 if(key.asymmetricKeyType!=='ed25519')throw new Error('Dedicated broker verification key required');
 return {brokerId:raw.brokerId,key,revision:raw.revision,ownerId:raw.ownerId,credentialRevision:raw.credentialRevision,customers:raw.customers as Record<string,string>};
}
export function parseOwnerAuthorizationPayload(raw:unknown){
 if(!record(raw)||!exact(raw,['version','kind','brokerId','policyRevision','ownerId','credentialRevision','requestId','customerId','reviewFingerprint','planDigest','challengeId','sessionBinding','authentication','confirmedAt','issuedAt','expiresAt'])||raw.version!==1||raw.kind!=='owner_license_authorization'||!id(raw.brokerId)||!sha(raw.policyRevision)||!id(raw.ownerId)||!sha(raw.credentialRevision)||!sha(raw.requestId)||!id(raw.customerId)||!sha(raw.reviewFingerprint)||!sha(raw.planDigest)||!sha(raw.challengeId)||!sha(raw.sessionBinding)||(raw.authentication!=='fresh_password_and_active_totp'&&raw.authentication!=='portal_session_and_active_totp')||!iso(raw.confirmedAt)||!iso(raw.issuedAt)||!iso(raw.expiresAt))throw new Error('Exact owner MFA transaction evidence required');
 const confirmed=Date.parse(raw.confirmedAt),issued=Date.parse(raw.issuedAt),expires=Date.parse(raw.expiresAt);
 if(issued<confirmed||issued-confirmed>60000||expires<=issued||expires-confirmed>300000)throw new Error('Invalid owner authorization lifetime');
 return {version:1,kind:'owner_license_authorization',brokerId:raw.brokerId,policyRevision:raw.policyRevision,ownerId:raw.ownerId,credentialRevision:raw.credentialRevision,requestId:raw.requestId,customerId:raw.customerId,reviewFingerprint:raw.reviewFingerprint,planDigest:raw.planDigest,challengeId:raw.challengeId,sessionBinding:raw.sessionBinding,authentication:raw.authentication as 'fresh_password_and_active_totp'|'portal_session_and_active_totp',confirmedAt:raw.confirmedAt,issuedAt:raw.issuedAt,expiresAt:raw.expiresAt};
}
export function ownerAuthorizationSigningBytes(raw:unknown){return Buffer.from('iassetspro-owner-license-authorization-v1\n'+JSON.stringify(parseOwnerAuthorizationPayload(raw)),'utf8');}
export function verifyOwnerLicenseAuthorization(raw:unknown,policy:OwnerAuthorizationPolicy,receiptInput:unknown,reviewInput:unknown,customer:VendorCustomer,target:Pick<InspectionEndpoint,'customerId'|'host'|'port'|'database'>,now=new Date(),expectedAuthentication:'fresh_password_and_active_totp'|'portal_session_and_active_totp'='fresh_password_and_active_totp'){
 if(!record(raw)||!exact(raw,['payload','signature'])||!b64(raw.signature,64))throw new Error('Independent broker signature required');
 const p=parseOwnerAuthorizationPayload(raw.payload),receipt=parseRequestReceipt(receiptInput),review=readOwnerReviewArtifact(reviewInput,receipt,customer,target,now);
 const t=now.getTime();
 if(!Number.isFinite(t)||t<Date.parse(p.issuedAt)||t>=Date.parse(p.expiresAt)||Date.parse(p.confirmedAt)<Date.parse(review.observedAt)||Date.parse(p.expiresAt)>Date.parse(review.expiresAt))throw new Error('Fresh authorization must match the current protected review');
 if(p.authentication!==expectedAuthentication||p.brokerId!==policy.brokerId||p.policyRevision!==policy.revision||p.ownerId!==policy.ownerId||p.credentialRevision!==policy.credentialRevision||p.ownerId!==receipt.draft.requestedBy||!Object.hasOwn(policy.customers,customer.id)||policy.customers[customer.id]!==receipt.draft.manifest.actorId||p.customerId!==customer.id||p.requestId!==receipt.id||p.planDigest!==review.planDigest||p.reviewFingerprint!==review.reviewFingerprint)throw new Error('Current owner authority or exact transaction mismatch');
 const bytes=ownerAuthorizationSigningBytes(raw.payload);
 if(!verify(null,bytes,policy.key,Buffer.from(raw.signature,'base64')))throw new Error('Invalid independent authorization evidence');
 return {authorizationType:'owner_mfa' as const,manifest:parseVendorManifest(receipt.draft.manifest),digest:p.planDigest,operators:[p.ownerId],requestId:receipt.id,approvalFingerprint:createHash('sha256').update(bytes).digest('hex'),expiresAt:p.expiresAt,policyRevision:p.policyRevision,brokerId:p.brokerId,reviewFingerprint:p.reviewFingerprint};
}
export type VerifiedOwnerAuthorization=ReturnType<typeof verifyOwnerLicenseAuthorization>;
