import {describe,expect,it,vi} from 'vitest';
import {createHmac,generateKeyPairSync,sign} from 'node:crypto';
import {verifyPaystackRenewalWebhook,renewalPaymentQuoteSigningBytes,renewalRequestDigest,verifyRenewalPaymentQuote,verifyRenewalPayment} from '../vendor-renewal-payment';
const now=new Date('2027-01-01T12:00:00.000Z'),id='d2f99f10-c390-489d-a089-cb3195e5f211';
const request={id,months:3,items:[{moduleId:'a',code:'repairs',validFrom:'2026-01-01T00:00:00.000Z',validUntil:'2027-02-01T00:00:00.000Z'}],status:'pending' as const,createdAt:'2027-01-01T00:00:00.000Z'};
const customer={id:'customer',companyId:'company',database:'customer_db',hostname:'customer.example.test',environment:'staging' as const,profile:'full' as const};
const key=generateKeyPairSync('ed25519');
const quote={version:1,requestId:id,customerId:customer.id,companyId:customer.companyId,requestDigest:renewalRequestDigest(request),months:3,invoiceId:'invoice',currency:'GHS',amountMinor:5000,provider:'paystack',environment:'test',reference:'renewal-'+id,policyRevision:'reviewed-policy-1',issuedAt:'2027-01-01T11:00:00.000Z',expiresAt:'2027-01-02T00:00:00.000Z'};
const envelope=(q=quote)=>({quote:q,signature:sign(null,renewalPaymentQuoteSigningBytes(q),key.privateKey).toString('base64')});
const policy={revision:'reviewed-policy-1',environment:'test' as const,key:key.publicKey,customers:['customer'],maxAmountMinor:10000};
const journal=Buffer.from(JSON.stringify([
 {id:'price-event',at:'2027-01-01T00:00:00.000Z',actor:'owner',kind:'price',packageId:'repair',priceId:'price',currency:'GHS',amount:5000,modules:['repairs']},
 {id:'term-event',at:'2027-01-01T00:01:00.000Z',actor:'owner',kind:'subscription',customerId:'customer',subscriptionId:'term',priceId:'price',startsAt:'2027-02-01T00:00:00.000Z',endsAt:'2027-05-01T00:00:00.000Z'},
 {id:'invoice-event',at:'2027-01-01T00:02:00.000Z',actor:'owner',kind:'invoice',customerId:'customer',subscriptionId:'term',invoiceId:'invoice',dueAt:'2027-01-02T00:00:00.000Z'}
]));
const event=Buffer.from(JSON.stringify({event:'charge.success',data:{reference:quote.reference,amount:5000,currency:'GHS',domain:'test',status:'success'}}));
const ts=Math.floor(now.getTime()/1000),secret='whsec_fixture_only_signing_secret',keyId='whk_fixture';
const sig=(body:Buffer,t=ts)=>'t='+t+',v1='+keyId+':'+createHmac('sha512',secret).update(String(t)+'.').update(body).digest('hex');
const signing={keys:[{id:keyId,secret}]};
describe('payment-confirmed renewal evidence',()=>{
 it('authenticates exact raw webhook bytes, time, key and scope',()=>{
  expect(verifyPaystackRenewalWebhook(event,sig(event),signing,now)).toMatchObject({reference:quote.reference,currency:'GHS',amountMinor:5000});
  for(const [raw,header] of [[Buffer.concat([event,Buffer.from(' ')]),sig(event)],[event,sig(event,ts-301)],[event,sig(event).replace(keyId,'wrong')]] as const)
   expect(()=>verifyPaystackRenewalWebhook(raw,header,signing,now)).toThrow();
 });
 it('binds signed quote to exact current pending request, customer, amount and invoice term',()=>{
  expect(verifyRenewalPaymentQuote(envelope(),policy,customer,request,journal,now).amountMinor).toBe(5000);
  expect(()=>verifyRenewalPaymentQuote({...envelope(),quote:{...quote,amountMinor:1}},policy,customer,request,journal,now)).toThrow();
  expect(()=>verifyRenewalPaymentQuote(envelope({...quote,amountMinor:1}),policy,customer,request,journal,now)).toThrow();
  expect(()=>verifyRenewalPaymentQuote(envelope(),policy,{...customer,id:'other'},request,journal,now)).toThrow();
  expect(()=>verifyRenewalPaymentQuote(envelope(),policy,customer,{...request,status:'completed'},journal,now)).toThrow();
  expect(()=>verifyRenewalPaymentQuote(envelope(),policy,customer,request,journal,new Date('2027-01-03Z'))).toThrow();
 });
 it('rejects partial payments, duplicate paid/refunded invoices, wrong package and wrong term',()=>{
  const original=JSON.parse(journal.toString('utf8'));
  for(const events of [
   [...original,{id:'p1',at:'2027-01-01T03:00:00.000Z',actor:'owner',kind:'payment',customerId:'customer',invoiceId:'invoice',reference:'partial',currency:'GHS',amount:1}],
   [...original,{id:'p1',at:'2027-01-01T03:00:00.000Z',actor:'owner',kind:'payment',customerId:'customer',invoiceId:'invoice',reference:quote.reference,currency:'GHS',amount:5000},{id:'r1',at:'2027-01-01T04:00:00.000Z',actor:'owner',kind:'refund',customerId:'customer',invoiceId:'invoice',paymentReference:quote.reference,reference:'refund',currency:'GHS',amount:5000}],
   original.map((x:{kind:string})=>x.kind==='price'?{...x,modules:['assets']}:x),
   original.map((x:{kind:string})=>x.kind==='subscription'?{...x,endsAt:'2027-06-01T00:00:00.000Z'}:x),
  ])expect(()=>verifyRenewalPaymentQuote(envelope(),policy,customer,request,Buffer.from(JSON.stringify(events)),now)).toThrow();
 });
 it('requires independent provider verification even with authentic webhook, no write or payment initiation',async()=>{
  const transport=vi.fn().mockResolvedValue(new Response(JSON.stringify({status:true,data:{status:'success',reference:quote.reference,domain:'test',currency:'GHS',amount:5000}}),{status:200,headers:{'content-type':'application/json'}}));
  const observed=await verifyRenewalPayment({envelope:envelope(),policy,customer,request,journal,webhook:event,signature:sig(event),signing,providerSecret:'sk_test_fixture_only',transport,now});
  expect(observed.status).toBe('verified_for_review');expect(observed.changesApplied).toBe(false);expect(transport).toHaveBeenCalledOnce();
  const mismatch=vi.fn().mockResolvedValue(new Response(JSON.stringify({status:true,data:{status:'success',reference:quote.reference,domain:'live',currency:'GHS',amount:5000}}),{status:200,headers:{'content-type':'application/json'}}));
  const declined=await verifyRenewalPayment({envelope:envelope(),policy,customer,request,journal,webhook:event,signature:sig(event),signing,providerSecret:'sk_test_fixture_only',transport:mismatch,now});expect(declined.status).toBe('unconfirmed');
 });
});
