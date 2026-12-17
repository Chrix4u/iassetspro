/** Same-origin owner step-up. A local issuer validates the portal owner's second factor;
 * only the separate, restricted worker may change customer entitlements. */
import {createPublicKey,randomBytes,sign,type KeyObject} from 'node:crypto';
import {parseOwnerAuthorizationPolicy,ownerAuthorizationSigningBytes,verifyOwnerLicenseAuthorization,type OwnerAuthorizationPolicy} from './vendor-owner-authorization';
import {brokerCredentialRevision} from './vendor-owner-broker';
import {canInspectCustomer,type VendorConsoleOperator} from './vendor-console-operators';
import {buildOwnerReviewArtifact,readOwnerReviewArtifact,type OwnerTransactionReview} from './vendor-owner-review';
import {parseRequestReceipt,type RequestReceipt} from './vendor-request-ledger';
import type {OwnerMfaStore} from './vendor-owner-mfa-store';
import type {VendorCustomer} from './vendor-customer-registry';
import type {InspectionEndpoint} from './vendor-inspection-target';
export const portalOutboxRoot='/var/lib/iassetspro-vendor-console/portal-owner-outbox';
export const portalPolicyRoot='/etc/iassetspro-portal-owner';
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function parsePortalOwnerPolicy(raw:unknown,operator:VendorConsoleOperator):OwnerAuthorizationPolicy{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).sort().join(',')!=='brokerId,customers,ownerId,publicKey,revision,version'||(raw as {version?:unknown}).version!==2)throw Error('Explicit integrated owner policy required');
 // The current password/MFA revision is checked by the trusted portal at the time
 // of step-up and attested in the signed payload. Password rotation needs no root re-enrollment.
 return parseOwnerAuthorizationPolicy({...raw,version:1,credentialRevision:brokerCredentialRevision(operator)});
}
export function verifyPortalOwnerAuthorization(raw:unknown,policy:OwnerAuthorizationPolicy,receipt:unknown,review:unknown,customer:VendorCustomer,target:InspectionEndpoint,now=new Date()){
 if(!raw||typeof raw!=='object'||!('payload' in raw))throw Error('Portal authorization required');
 return verifyOwnerLicenseAuthorization(raw,policy,receipt,review,customer,target,now,'portal_session_and_active_totp');
}
type Context={customer:VendorCustomer;receipt:RequestReceipt;operator:VendorConsoleOperator;sessionBinding:string};
export type PortalOwnerReview={review:OwnerTransactionReview;challengeId:string;expiresAt:string};
type Challenge={context:Context;artifact:unknown;review:OwnerTransactionReview;credentialRevision:string;policyRevision:string;expiresAt:string};
export function createIntegratedOwnerAuthority(deps:{policy:()=>OwnerAuthorizationPolicy;key:KeyObject;mfa:Pick<OwnerMfaStore,'status'|'verify'>;target:(c:VendorCustomer)=>InspectionEndpoint;preview:(c:VendorCustomer,r:RequestReceipt)=>Promise<unknown>;deliver:(receipt:RequestReceipt,review:unknown,envelope:unknown)=>void;pending:(c:VendorCustomer,r:RequestReceipt)=>boolean;now?:()=>Date}){
 const now=deps.now??(()=>new Date());const challenges=new Map<string,Challenge>();const attempts=new Map<string,{slot:number;count:number}>();
 const validate=(c:Context)=>{const policy=deps.policy(),r=parseRequestReceipt(c.receipt),o=c.operator,t=deps.target(c.customer),revision=brokerCredentialRevision(o);
  if(revision!==policy.credentialRevision||!sha(c.sessionBinding)||o.id!==policy.ownerId||r.draft.requestedBy!==o.id||r.draft.customerId!==c.customer.id||r.draft.environment!==c.customer.environment||r.draft.manifest.database!==c.customer.database||r.draft.manifest.companyId!==c.customer.companyId||!canInspectCustomer(o,c.customer.id)||!Object.hasOwn(policy.customers,c.customer.id)||policy.customers[c.customer.id]!==r.draft.manifest.actorId||o.requesterActors?.[c.customer.id]!==r.draft.manifest.actorId||c.customer.profile!=='full'||t.customerId!==c.customer.id||t.database!==c.customer.database||deps.mfa.status(o.id,o.mfaGeneration!).status!=='active')throw Error('Scoped owner session and active MFA required');
  if(deps.key.type!=='private'||deps.key.asymmetricKeyType!=='ed25519'||!createPublicKey(deps.key).equals(policy.key))throw Error('Portal issuer key mismatch');
  return {policy,r,t,revision};};
 const prune=()=>{const t=now().getTime();for(const [id,c] of challenges)if(Date.parse(c.expiresAt)<=t)challenges.delete(id);for(const [id,a] of attempts)if(a.slot<Math.floor(t/60000)-1)attempts.delete(id);};
 return {
  pending(c:Context){validate(c);return deps.pending(c.customer,c.receipt);},
  async begin(c:Context):Promise<PortalOwnerReview>{prune();const v=validate(c);if(deps.pending(c.customer,c.receipt))throw Error('Authorization is already queued');
   const preview=JSON.parse(JSON.stringify(await deps.preview(c.customer,c.receipt)));const observed=now();const checked=validate(c);if(checked.policy.revision!==v.policy.revision||checked.revision!==v.revision||JSON.stringify(checked.t)!==JSON.stringify(v.t))throw Error('Authorization configuration changed');
   const artifact=buildOwnerReviewArtifact(v.r,preview,c.customer,v.t,observed),review=readOwnerReviewArtifact(artifact,v.r,c.customer,v.t,observed);
   const expiresAt=new Date(Math.min(observed.getTime()+300000,Date.parse(review.expiresAt))).toISOString(),challengeId=randomBytes(32).toString('hex');
   for(const [id,x] of challenges)if(x.context.sessionBinding===c.sessionBinding&&x.context.receipt.id===c.receipt.id)challenges.delete(id);
   if(challenges.size>=128)throw Error('Review capacity reached');challenges.set(challengeId,{context:c,artifact,review,credentialRevision:v.revision,policyRevision:v.policy.revision,expiresAt});return {review,challengeId,expiresAt};},
  confirm(c:Context,input:{challengeId:string;reviewFingerprint:string;factor:string;confirmed:boolean}){prune();const v=validate(c);const ch=challenges.get(input.challengeId);if(!ch||ch.context.sessionBinding!==c.sessionBinding||ch.context.operator.id!==c.operator.id||ch.context.customer.id!==c.customer.id||JSON.stringify(ch.context.receipt)!==JSON.stringify(c.receipt))throw Error('Reopen your review');
   challenges.delete(input.challengeId);if(!input.confirmed||input.reviewFingerprint!==ch.review.reviewFingerprint||ch.credentialRevision!==v.revision||ch.policyRevision!==v.policy.revision||deps.pending(c.customer,c.receipt))throw Error('Exact transaction confirmation required');
   const t=now(),slot=Math.floor(t.getTime()/60000),prior=attempts.get(c.operator.id),count=prior?.slot===slot?prior.count+1:1;attempts.set(c.operator.id,{slot,count});if(count>5||!/^\d{6}$/.test(input.factor)||!deps.mfa.verify(c.operator.id,c.operator.mfaGeneration!,'login',input.factor,t.getTime()))throw Error('Fresh authenticator verification failed');
   const verified=validate(c),issued=now();if(verified.revision!==v.revision||verified.policy.revision!==v.policy.revision||issued.getTime()>=Date.parse(ch.expiresAt))throw Error('Review or authorization changed');
   const payload={version:1,kind:'owner_license_authorization',brokerId:v.policy.brokerId,policyRevision:v.policy.revision,ownerId:c.operator.id,credentialRevision:v.revision,requestId:v.r.id,customerId:c.customer.id,reviewFingerprint:ch.review.reviewFingerprint,planDigest:ch.review.planDigest,challengeId:input.challengeId,sessionBinding:c.sessionBinding,authentication:'portal_session_and_active_totp',confirmedAt:t.toISOString(),issuedAt:issued.toISOString(),expiresAt:new Date(Math.min(t.getTime()+300000,Date.parse(ch.review.expiresAt))).toISOString()};
   const envelope={payload,signature:sign(null,ownerAuthorizationSigningBytes(payload),deps.key).toString('base64')};verifyPortalOwnerAuthorization(envelope,v.policy,v.r,ch.artifact,c.customer,v.t,issued);deps.deliver(v.r,ch.artifact,envelope);
  }
 };
}
export type IntegratedOwnerAuthority=ReturnType<typeof createIntegratedOwnerAuthority>;
