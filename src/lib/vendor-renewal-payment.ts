/** Worker-side payment evidence primitives. Do not expose quote signing keys or
 * provider credentials to customer app or vendor console; this module never
 * initiates checkout, writes a commercial event or extends an entitlement. */
import {createHash,createHmac,timingSafeEqual,verify,type KeyObject} from 'node:crypto';
import {projectCommercialJournal} from './vendor-commercial-journal';
import {verifyReviewedProviderPayment} from './vendor-provider-payment-verification';
import type {VendorCustomer} from './vendor-customer-registry';
import type {VendorRenewalRequest} from './vendor-customer-renewals';
import {extendUtc} from './vendor-module-renewal-draft';

type Currency='GHS'|'USD'|'EUR'|'GBP';
type Mode='test'|'live';
type Quote={version:1;requestId:string;customerId:string;companyId:string;requestDigest:string;months:number;invoiceId:string;currency:Currency;amountMinor:number;provider:'paystack';environment:Mode;reference:string;policyRevision:string;issuedAt:string;expiresAt:string};
type Policy={revision:string;environment:Mode;key:KeyObject;customers:readonly string[];maxAmountMinor:number};
type WebhookSigning={keys:readonly {id:string;secret:string}[]};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const currency=(x:unknown):x is Currency=>['GHS','USD','EUR','GBP'].includes(x as string);
const amount=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=1e12;
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const keys=['version','requestId','customerId','companyId','requestDigest','months','invoiceId','currency','amountMinor','provider','environment','reference','policyRevision','issuedAt','expiresAt'];
export function renewalRequestDigest(r:VendorRenewalRequest){
 return sha(JSON.stringify([r.id,r.months,r.createdAt,r.items.map(x=>[x.moduleId,x.code,x.validFrom,x.validUntil])]));
}
function parseQuote(raw:unknown):Quote{
 if(!object(raw)||Object.keys(raw).length!==keys.length||!keys.every(k=>Object.hasOwn(raw,k))||raw.version!==1||
 !uuid(raw.requestId)||!id(raw.customerId)||!id(raw.companyId)||!id(raw.invoiceId)||!id(raw.policyRevision)||
 typeof raw.requestDigest!=='string'||! /^[a-f0-9]{64}$/.test(raw.requestDigest)||typeof raw.months!=='number'||!Number.isInteger(raw.months)||raw.months<1||raw.months>12||
 !currency(raw.currency)||!amount(raw.amountMinor)||raw.provider!=='paystack'||raw.environment!=='test'&&raw.environment!=='live'||raw.reference!=='renewal-'+raw.requestId||
 !iso(raw.issuedAt)||!iso(raw.expiresAt)||raw.issuedAt>=raw.expiresAt)throw Error('Exact reviewed renewal quote required');
 return Object.fromEntries(keys.map(k=>[k,raw[k]])) as Quote;
}
export function renewalPaymentQuoteSigningBytes(raw:unknown){return Buffer.from('iassetspro-renewal-quote-v1\n'+JSON.stringify(parseQuote(raw)));}
export type CheckoutReservation={status:'checkout_pending';requestId:string;reference:string;quoteDigest:string};
export function assertExactCheckoutReservation(q:ReturnType<typeof verifyRenewalQuoteScope>,raw:unknown):CheckoutReservation{
 if(!object(raw)||Object.keys(raw).sort().join(',')!=='quoteDigest,reference,requestId,status'||raw.status!=='checkout_pending'||raw.requestId!==q.requestId||raw.reference!==q.reference||raw.quoteDigest!==createHash('sha256').update(renewalPaymentQuoteSigningBytes(q)).digest('hex'))throw Error('Exact persisted checkout reservation required');
 return raw as CheckoutReservation;
}

export function verifyRenewalQuoteScope(envelope:unknown,policy:Policy,customer:VendorCustomer,request:VendorRenewalRequest,now=new Date()){
 if(!object(envelope)||Object.keys(envelope).sort().join(',')!=='quote,signature'||typeof envelope.signature!=='string'||! /^[A-Za-z0-9+/]{86}==$/.test(envelope.signature))throw Error('Signed vendor quote required');
 const q=parseQuote(envelope.quote);
 if(!verify(null,renewalPaymentQuoteSigningBytes(q),policy.key,Buffer.from(envelope.signature,'base64')))throw Error('Quote signature mismatch');
 if(!Number.isFinite(now.getTime())||q.issuedAt>now.toISOString()||q.expiresAt<=now.toISOString()||q.issuedAt<request.createdAt||
 q.policyRevision!==policy.revision||q.environment!==policy.environment||!policy.customers.includes(customer.id)||
 q.customerId!==customer.id||q.companyId!==customer.companyId||customer.profile!=='full'||(customer.environment==='production'?q.environment!=='live':q.environment!=='test')||
 request.status!=='pending'||request.id!==q.requestId||q.months!==request.months||q.requestDigest!==renewalRequestDigest(request)||!amount(policy.maxAmountMinor)||q.amountMinor>policy.maxAmountMinor)throw Error('Quote policy or request mismatch');
 return q;
}
export function verifyRenewalPaymentQuote(envelope:unknown,policy:Policy,customer:VendorCustomer,request:VendorRenewalRequest,journal:Buffer,now=new Date()){
 const q=verifyRenewalQuoteScope(envelope,policy,customer,request,now);
 if(journal.length>16*1024*1024)throw Error('Commercial journal too large');
 const p=projectCommercialJournal(JSON.parse(journal.toString('utf8')),new Set(policy.customers),now);
 const invoice=p.invoices.find(i=>i.id===q.invoiceId&&i.customerId===q.customerId);
 const term=invoice&&p.subscriptions.find(s=>s.subscriptionId===invoice.subscriptionId&&s.customerId===q.customerId);
 const price=term&&p.prices.find(x=>x.priceId===term.priceId);
 if(!invoice||!term||!price||invoice.currency!==q.currency||invoice.amount!==q.amountMinor||invoice.outstanding!==q.amountMinor||invoice.paid!==0||invoice.refunded!==0||
 term.endsAt!==extendUtc(new Date(term.startsAt),q.months)||JSON.stringify([...price.modules].sort())!==JSON.stringify(request.items.map(x=>x.code).sort()))throw Error('Invoice or exact renewal term mismatch');
 return q;
}

/** Paystack-Signature timestamped signing only; requires commissioned signing secret.
 * Official contract: https://paystack.com/docs/payments/webhooks/ */
export function verifyPaystackRenewalWebhook(raw:Buffer,header:string,config:WebhookSigning,now=new Date()){
 if(!Buffer.isBuffer(raw)||raw.length<1||raw.length>131072||typeof header!=='string'||header.length>4096||!Number.isFinite(now.getTime())||!config.keys.length||config.keys.length>5)throw Error('Webhook verification unavailable');
 const pieces=header.split(',').map(x=>x.trim()),times=pieces.filter(x=>x.startsWith('t='));
 if(times.length!==1||!/^t=[0-9]{10}$/.test(times[0]))throw Error('Invalid webhook timestamp');
 const t=times[0].slice(2);
 if(Math.abs(now.getTime()/1000-Number(t))>300)throw Error('Webhook timestamp outside window');
 let matched=false;
 for(const entry of pieces.filter(x=>x.startsWith('v1='))){
  const m=/^v1=(whk_[a-zA-Z0-9_-]{1,128}):([a-f0-9]{128})$/.exec(entry);if(!m)continue;
  const key=config.keys.find(x=>x.id===m[1]);if(!key||!key.secret.startsWith('whsec_')||key.secret.length<16)continue;
  const expected=createHmac('sha512',key.secret).update(t+'.').update(raw).digest();
  if(timingSafeEqual(expected,Buffer.from(m[2],'hex')))matched=true;
 }
 if(!matched)throw Error('Webhook signature mismatch');
 const json:unknown=JSON.parse(raw.toString('utf8'));
 if(!object(json)||json.event!=='charge.success'||!object(json.data))throw Error('Not a successful charge event');
 const d=json.data;
 if(d.status!=='success'||!id(d.reference)||!amount(d.amount)||!currency(d.currency)||d.domain!=='test'&&d.domain!=='live')throw Error('Invalid payment signal');
 return {reference:d.reference,amountMinor:d.amount,currency:d.currency,environment:d.domain};
}
export async function verifyRenewalPayment(input:{envelope:unknown;policy:Policy;customer:VendorCustomer;request:VendorRenewalRequest;journal:Buffer;webhook:Buffer;signature:string;signing:WebhookSigning;providerSecret:string;transport?:typeof fetch;now?:Date}){
 const now=input.now??new Date(),q=verifyRenewalPaymentQuote(input.envelope,input.policy,input.customer,input.request,input.journal,now);
 const signal=verifyPaystackRenewalWebhook(input.webhook,input.signature,input.signing,now);
 if(signal.reference!==q.reference||signal.amountMinor!==q.amountMinor||signal.currency!==q.currency||signal.environment!==q.environment)throw Error('Webhook and reviewed quote differ');
 const proof=await verifyReviewedProviderPayment(input.journal,{version:1,provider:q.provider,environment:q.environment,customerId:q.customerId,invoiceId:q.invoiceId,reference:q.reference,currency:q.currency,amountMinor:q.amountMinor,approvalReference:q.requestId},{provider:'paystack',secret:input.providerSecret},new Set(input.policy.customers),input.transport,now);
 return {requestId:q.requestId,reference:q.reference,status:proof.status==='matches_provider_response'?'verified_for_review' as const:'unconfirmed' as const,proof,changesApplied:false as const};
}
