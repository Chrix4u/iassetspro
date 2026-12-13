import {createHash} from 'node:crypto';
import type {CommercialEvent} from './vendor-commercial-journal';
import type {VendorCustomer} from './vendor-customer-registry';
import {reviewProviderPayment,verifyReviewedProviderPayment} from './vendor-provider-payment-verification';

const sha=(v:Buffer)=>createHash('sha256').update(v).digest('hex');
type Input={policy:Buffer;credentials:Buffer};
export function prepareCommercialPaymentEvidence(journal:Buffer,event:CommercialEvent,approvalReference:string,evidence:unknown,registry:VendorCustomer[],input:Input|null,now=new Date()){
 if(event.kind!=='payment'){
  if(evidence!==undefined||input!==null)throw new Error('Payment evidence only applies to receipts');
  return null;
 }
 if(evidence!=='manual_attested'&&evidence!=='provider_verified')throw new Error('Explicit receipt evidence mode required');
 if(evidence==='manual_attested'){
  if(input!==null)throw new Error('Unexpected provider evidence');
  return {kind:'manual_attested' as const,context:Buffer.from('manual_attested'),verify:async()=>({kind:'manual_attested' as const,providerVerified:false,bankSettlementVerified:false})};
 }
 if(!input)throw new Error('Private provider verification inputs required');
 const customer=registry.find(c=>c.id===event.customerId);
 if(!customer)throw new Error('Unknown payment customer');
 const ids=new Set(registry.map(c=>c.id)),policy:unknown=JSON.parse(input.policy.toString('utf8')),credentials:unknown=JSON.parse(input.credentials.toString('utf8'));
 const r=reviewProviderPayment(journal,policy,ids,now),e=r.expectation;
 if(e.customerId!==event.customerId||e.invoiceId!==event.invoiceId||e.reference!==event.reference||e.currency!==event.currency||e.amountMinor!==event.amount||e.approvalReference!==approvalReference||e.environment!==(customer.environment==='production'?'live':'test'))throw new Error('Provider evidence does not match exact receipt and installation');
 const context=Buffer.from(JSON.stringify({kind:evidence,policySha256:sha(input.policy),configurationSha256:sha(input.credentials)}));
 return {kind:'provider_verified' as const,context,verify:async(transport:typeof fetch=fetch)=>{
  const result=await verifyReviewedProviderPayment(journal,policy,credentials,ids,transport,now);
  if(result.status!=='matches_provider_response'||result.journalSha256!==r.journalSha256||result.expectationSha256!==r.expectationSha256)throw new Error('Provider payment not confirmed');
  return {kind:'provider_verified' as const,providerVerified:true,bankSettlementVerified:false,provider:e.provider,environment:e.environment,environmentEvidence:result.environmentEvidence,observedAt:result.observedAt,journalSha256:result.journalSha256,expectationSha256:result.expectationSha256};
 }};
}
