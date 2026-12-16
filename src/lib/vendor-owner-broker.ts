/** Independent broker core. Not a console endpoint. Its trusted transport must
 * supply independently authenticated sessions and obtain protected inputs;
 * never accept caller-supplied policy, credentials state, signing keys or review
 * artifacts as authority. The core cannot write to customer databases.
 */
import {createHash,createPublicKey,sign,type KeyObject} from 'node:crypto';
import {parseRequestReceipt} from './vendor-request-ledger';
import {readOwnerReviewArtifact} from './vendor-owner-review';
import {ownerAuthorizationSigningBytes,verifyOwnerLicenseAuthorization,type OwnerAuthorizationPolicy} from './vendor-owner-authorization';
import type {OwnerChallengeStore,ChallengeBinding} from './vendor-owner-challenges';
import {verifyOwnerPassword} from './vendor-owner-password-store';
import {canInspectCustomer,type VendorConsoleOperator} from './vendor-console-operators';
import type {OwnerMfaStore} from './vendor-owner-mfa-store';
import type {VendorCustomer} from './vendor-customer-registry';
import type {InspectionEndpoint} from './vendor-inspection-target';
type Session={ownerId:string;binding:string;credentialRevision:string;authentication:'login'|'recover'|'enroll';expiresAt:string};
type Context={policy:OwnerAuthorizationPolicy;operator:VendorConsoleOperator;session:Session;receipt:unknown;review:unknown;customer:VendorCustomer;target:InspectionEndpoint};
type Dependencies={current:()=>Context;challenges:OwnerChallengeStore;mfa:Pick<OwnerMfaStore,'status'|'verify'>;signingKey:KeyObject;now?:()=>Date};
const digest=(v:string)=>createHash('sha256').update(v).digest('hex');
export function brokerCredentialRevision(operator:VendorConsoleOperator){
 if(!operator.passwordManagement||!operator.passwordVerifier||!operator.mfaGeneration)throw new Error('Commissioned owner password and MFA required');
 return digest('iassetspro-broker-credential-revision-v1\n'+JSON.stringify({id:operator.id,tokenHash:operator.tokenHash,mfaGeneration:operator.mfaGeneration}));
}
export function createOwnerAuthorizationBroker(deps:Dependencies){
 const now=deps.now??(()=>new Date());
 const checked=()=>{
  const ctx=deps.current(),t=now(),{policy,operator,session,customer,target}=ctx;
  const receipt=parseRequestReceipt(ctx.receipt),review=readOwnerReviewArtifact(ctx.review,receipt,customer,target,t);
  const revision=brokerCredentialRevision(operator);
  if(deps.signingKey.type!=='private'||deps.signingKey.asymmetricKeyType!=='ed25519'||!createPublicKey(deps.signingKey).export({format:'der',type:'spki'}).equals(policy.key.export({format:'der',type:'spki'})))throw new Error('Independent broker key mismatch');
  if(target.customerId!==customer.id||operator.id!==policy.ownerId||session.ownerId!==operator.id||session.authentication!=='login'||!Number.isFinite(Date.parse(session.expiresAt))||Date.parse(session.expiresAt)<=t.getTime()||! /^[a-f0-9]{64}$/.test(session.binding)||session.credentialRevision!==revision||policy.credentialRevision!==revision||receipt.draft.requestedBy!==operator.id||!canInspectCustomer(operator,customer.id)||!Object.hasOwn(policy.customers,customer.id)||policy.customers[customer.id]!==receipt.draft.manifest.actorId||operator.requesterActors?.[customer.id]!==receipt.draft.manifest.actorId||deps.mfa.status(operator.id,operator.mfaGeneration!).status!=='active')throw new Error('Current independently authenticated owner scope required');
  return {ctx,receipt,review,t,revision};
 };
 const binding=(c:ReturnType<typeof checked>,expiresAt:string):ChallengeBinding=>({ownerId:c.ctx.operator.id,customerId:c.ctx.customer.id,requestId:c.receipt.id,reviewFingerprint:c.review.reviewFingerprint,planDigest:c.review.planDigest,policyRevision:c.ctx.policy.revision,credentialRevision:c.revision,sessionBinding:c.ctx.session.binding,expiresAt});
 return {
  begin(){
   const c=checked(),expiresAt=new Date(Math.min(c.t.getTime()+120000,Date.parse(c.review.expiresAt),Date.parse(c.ctx.session.expiresAt))).toISOString();
   const challenge=deps.challenges.issue(binding(c,expiresAt),c.t);
   // The trusted broker UI must render this exact review before confirmation.
   return {challengeId:challenge.challengeId,expiresAt,customer:{id:c.ctx.customer.id,hostname:c.ctx.customer.hostname,environment:c.ctx.customer.environment},reference:c.receipt.draft.manifest.reference,review:c.review};
  },
  confirm(input:{challengeId:string;expiresAt:string;reviewFingerprint:string;password:string;factor:string;confirmed:boolean}){
   const c=checked();
   if(input.confirmed!==true||input.reviewFingerprint!==c.review.reviewFingerprint)throw new Error('Exact transaction confirmation required');
   const expected=binding(c,input.expiresAt);
   const challenge=deps.challenges.consume(input.challengeId,expected,c.t);
   const operator=c.ctx.operator;
   if(typeof input.password!=='string'||!verifyOwnerPassword(operator,input.password,8)||!deps.mfa.verify(operator.id,operator.mfaGeneration!,'login',input.factor,c.t.getTime()))throw new Error('Fresh owner verification failed');
   const verified=checked();
   if(JSON.stringify(binding(verified,input.expiresAt))!==JSON.stringify(expected)||verified.ctx.policy.brokerId!==c.ctx.policy.brokerId||verified.t.getTime()>=Date.parse(challenge.expiresAt))throw new Error('Owner or transaction changed during confirmation');
   const confirmedAt=c.t.toISOString(),issuedAt=verified.t.toISOString(),expiresAt=new Date(Math.min(c.t.getTime()+300000,Date.parse(verified.review.expiresAt),Date.parse(verified.ctx.session.expiresAt))).toISOString();
   const payload={version:1,kind:'owner_license_authorization',brokerId:verified.ctx.policy.brokerId,policyRevision:expected.policyRevision,ownerId:expected.ownerId,credentialRevision:expected.credentialRevision,requestId:expected.requestId,customerId:expected.customerId,reviewFingerprint:expected.reviewFingerprint,planDigest:expected.planDigest,challengeId:challenge.challengeId,sessionBinding:expected.sessionBinding,authentication:'fresh_password_and_active_totp',confirmedAt,issuedAt,expiresAt};
   const envelope={payload,signature:sign(null,ownerAuthorizationSigningBytes(payload),deps.signingKey).toString('base64')};
   verifyOwnerLicenseAuthorization(envelope,verified.ctx.policy,verified.receipt,verified.ctx.review,verified.ctx.customer,verified.ctx.target,verified.t);
   return envelope;
  }
 };
}
