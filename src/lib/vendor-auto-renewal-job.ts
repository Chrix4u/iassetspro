/** Sandbox-only composition for independently preapproved payment fulfillment.
 * The caller must supply a real protected sandbox guard whose lock spans the
 * entire operation, including the commercial journal writer and entitlement
 * executor. No public route, live worker, or production signer is enrolled. */
import {createHash} from 'node:crypto';
import {executeCommercialAppend,prepareCommercialAppend,type CommercialAppendOperations} from './vendor-commercial-append';
import type {CommercialEvent} from './vendor-commercial-journal';
import {verifyAutoRenewalPolicy} from './vendor-auto-renewal-policy';
import {verifyRenewalPayment,verifyRenewalQuoteScope,assertExactCheckoutReservation,type CheckoutReservation} from './vendor-renewal-payment';
import {createCustomerRenewalDraft} from './vendor-module-renewal-draft';
import type {createRenewalCheckoutRegister} from './vendor-renewal-checkout';
import type {inspectVendorCustomer} from './vendor-customer-inspection';
import type {VendorRenewalRequest} from './vendor-customer-renewals';

type VerifyInput=Parameters<typeof verifyRenewalPayment>[0];
type Draft=ReturnType<typeof createCustomerRenewalDraft>;
type Claim={requestId:string;reference:string;fingerprint:string};
export type SandboxPaymentAuthorization=Claim & {
 authorizationType:'sandbox_payment_confirmed';reservation:CheckoutReservation;draft:Draft;planDigest:string;policyFingerprint:string;paymentFingerprint:string;operators:string[];expiresAt:string;
};
type Guard={
 sandboxOnly:true;actorId:string;
 assertRecoveryAndFence:()=>Promise<void>;
 loadCurrent:()=>Promise<{request:VendorRenewalRequest;reservation:CheckoutReservation|null;snapshot:Awaited<ReturnType<typeof inspectVendorCustomer>>}>;
 commercial:CommercialAppendOperations;
 preview:(manifest:Draft['manifest'],reservation:CheckoutReservation)=>Promise<{digest:string}>;
 apply:(approval:SandboxPaymentAuthorization)=>Promise<unknown>;
 observeCompletion:(claim:Claim)=>Promise<boolean>;
};
type Input=Omit<VerifyInput,'journal'> & {reservation:CheckoutReservation;authorization:unknown;authorities:Parameters<typeof verifyAutoRenewalPolicy>[1];register:ReturnType<typeof createRenewalCheckoutRegister>};
type Dependencies={withProtectedGuard:<T>(callback:(g:Guard)=>Promise<T>)=>Promise<T>};
const sha=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex');
const digest=(v:string)=>/^[a-f0-9]{64}$/.test(v);
export async function executeSandboxAutoRenewal(input:Input,deps:Dependencies){
 const now=input.now??new Date();
 if(input.customer.environment!=='staging'||input.policy.environment!=='test'||!/^sk_test_[!-~]{8,500}$/.test(input.providerSecret))throw Error('Sandbox-only automatic renewal');
 return deps.withProtectedGuard(async guard=>{
  if(guard.sandboxOnly!==true)throw Error('Protected sandbox guard required');
  const q=verifyRenewalQuoteScope(input.envelope,input.policy,input.customer,input.request,now);
  const reservation=assertExactCheckoutReservation(q,input.reservation);
  const policy=verifyAutoRenewalPolicy(input.authorization,input.authorities,{customerId:input.customer.id,companyId:input.customer.companyId,actorId:guard.actorId,environment:q.environment,provider:q.provider,currency:q.currency,amountMinor:q.amountMinor,modules:input.request.items.map(m=>m.code),months:q.months,policyRevision:q.policyRevision},now);
  input.register.assertReadyForQuote(q);
  const prior=input.register.fulfillment(q);
  if(prior){
   const claim={requestId:q.requestId,reference:q.reference,fingerprint:prior.fingerprint};
   // An uncertain claim is never replayed. Only authoritative completion
   // observation may finish reconciliation, without another payment or grant.
   if(await guard.observeCompletion(claim)){
    input.register.markFulfilled(q,claim.fingerprint);
    return {status:'already_completed' as const,reference:q.reference};
   }
   return {status:'reconciliation_required' as const,reference:q.reference};
  }
  const observed=await guard.loadCurrent();
  if(observed.request.status!=='checkout_pending')throw Error('Authoritative checkout reservation status required');
  assertExactCheckoutReservation(q,observed.reservation);
  const pendingIntent={...observed.request,status:'pending' as const};
  const fresh=verifyRenewalQuoteScope(input.envelope,input.policy,input.customer,pendingIntent,now);
  if(fresh.requestDigest!==q.requestDigest)throw Error('Current renewal changed');
  await guard.assertRecoveryAndFence();
  const journal=guard.commercial.readCurrent(),payment=await verifyRenewalPayment({...input,request:pendingIntent,journal,now});
  if(payment.status!=='verified_for_review'||payment.proof.status!=='matches_provider_response')return {status:'payment_unconfirmed' as const,reference:q.reference};
  if(payment.proof.journalSha256!==sha(journal)||payment.proof.environmentEvidence!=='provider_response')throw Error('Independent payment evidence changed');
  const draft=createCustomerRenewalDraft(input.customer,{id:input.authorities.requester.id,customers:[q.customerId],tokenHash:'a'.repeat(64),requesterActors:{[q.customerId]:guard.actorId}},observed.snapshot,pendingIntent,now);
  const preview=await guard.preview(draft.manifest,reservation);
  if(!digest(preview.digest))throw Error('Exact protected plan digest required');
  const event:CommercialEvent={kind:'payment',id:'auto-renewal-'+q.requestId,at:now.toISOString(),actor:guard.actorId,customerId:q.customerId,invoiceId:q.invoiceId,reference:q.reference,currency:q.currency,amount:q.amountMinor};
  const append=prepareCommercialAppend(journal,event,new Set(input.policy.customers),guard.actorId,q.requestId,now);
  const paymentFingerprint=sha(JSON.stringify({reference:q.reference,requestId:q.requestId,proof:payment.proof,append:append.review}));
  const fingerprint=sha(JSON.stringify({policyFingerprint:policy.policyFingerprint,paymentFingerprint,reservation,manifest:draft.manifest,planDigest:preview.digest}));
  const approval:SandboxPaymentAuthorization={requestId:q.requestId,reference:q.reference,fingerprint,authorizationType:'sandbox_payment_confirmed',reservation,draft,planDigest:preview.digest,policyFingerprint:policy.policyFingerprint,paymentFingerprint,operators:policy.operators,expiresAt:new Date(Math.min(Date.parse(q.expiresAt),Date.parse(policy.expiresAt),now.getTime()+300000)).toISOString()};
  await guard.assertRecoveryAndFence();
  if(!input.register.claimFulfillment(q,fingerprint))return {status:'reconciliation_required' as const,reference:q.reference};
  try{
   // Only for the explicitly preapproved sandbox policy. The normal live
   // commercial/manual signing workflow remains unchanged.
   executeCommercialAppend(event,new Set(input.policy.customers),guard.actorId,q.requestId,'--apply',guard.commercial,append.review.reviewDigest,now);
   await guard.assertRecoveryAndFence();
   await guard.apply(approval);
   if(!await guard.observeCompletion(approval))return {status:'reconciliation_required' as const,reference:q.reference};
   input.register.markFulfilled(q,fingerprint);
   return {status:'completed' as const,reference:q.reference};
  }catch{
   // A lost outcome is never repeated; guard/job reconciliation is required.
   return {status:'reconciliation_required' as const,reference:q.reference};
  }
 });
}
