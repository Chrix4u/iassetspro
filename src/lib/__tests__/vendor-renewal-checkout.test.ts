import {describe,it,expect,vi,afterEach,beforeEach} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {createRenewalCheckoutRegister,initializeRenewalCheckout} from '../vendor-renewal-checkout';
import {renewalRequestDigest,renewalPaymentQuoteSigningBytes} from '../vendor-renewal-payment';

const now=new Date('2027-01-01T12:00:00.000Z'),id='d2f99f10-c390-489d-a089-cb3195e5f211';
const request={id,months:3,items:[{moduleId:'a',code:'repairs',validFrom:'2026-01-01T00:00:00.000Z',validUntil:'2027-02-01T00:00:00.000Z'}],status:'pending' as const,createdAt:'2027-01-01T00:00:00.000Z'};
const customer={id:'customer',companyId:'company',database:'customer_db',hostname:'customer.example.test',environment:'staging' as const,profile:'full' as const};
const key=generateKeyPairSync('ed25519');
const quote={version:1,requestId:id,customerId:customer.id,companyId:customer.companyId,requestDigest:renewalRequestDigest(request),months:3,invoiceId:'invoice',currency:'GHS',amountMinor:5000,provider:'paystack',environment:'test',reference:'renewal-'+id,policyRevision:'reviewed-policy-1',issuedAt:'2027-01-01T11:00:00.000Z',expiresAt:'2027-01-02T00:00:00.000Z'};
const envelope={quote,signature:sign(null,renewalPaymentQuoteSigningBytes(quote),key.privateKey).toString('base64')};
const policy={revision:'reviewed-policy-1',environment:'test' as const,key:key.publicKey,customers:['customer'],maxAmountMinor:10000};
const journal=Buffer.from(JSON.stringify([
 {id:'price-event',at:'2027-01-01T00:00:00.000Z',actor:'owner',kind:'price',packageId:'repair',priceId:'price',currency:'GHS',amount:5000,modules:['repairs']},
 {id:'term-event',at:'2027-01-01T00:01:00.000Z',actor:'owner',kind:'subscription',customerId:'customer',subscriptionId:'term',priceId:'price',startsAt:'2027-02-01T00:00:00.000Z',endsAt:'2027-05-01T00:00:00.000Z'},
 {id:'invoice-event',at:'2027-01-01T00:02:00.000Z',actor:'owner',kind:'invoice',customerId:'customer',subscriptionId:'term',invoiceId:'invoice',dueAt:'2027-01-02T00:00:00.000Z'}
]));
const ok=()=>new Response(JSON.stringify({status:true,data:{authorization_url:'https://checkout.paystack.com/synthetic123',reference:quote.reference,access_code:'never-return-this'}}),{status:200,headers:{'Content-Type':'application/json'}});
let directory:string;
beforeEach(()=>{directory=mkdtempSync(join(tmpdir(),'renewal-ci-'));});
afterEach(()=>rmSync(directory,{recursive:true,force:true}));
const reservation={status:'checkout_pending' as const,requestId:id,reference:quote.reference,quoteDigest:createHash('sha256').update(renewalPaymentQuoteSigningBytes(quote)).digest('hex')};
const args=()=>({envelope,policy,customer,request,reservation,journal,email:'synthetic@example.test',providerSecret:'sk_test_fixture_only',now,register:createRenewalCheckoutRegister(directory,process.getuid!())});
describe('private sandbox checkout initialization',()=>{
 it('posts exact approved invoice amount and returns only the payment URL; duplicate reopens same persisted checkout',async()=>{
  const transport=vi.fn().mockImplementation(async()=>ok());
  const result=await initializeRenewalCheckout({...args(),transport});
  expect(result).toEqual({status:'checkout_ready',reference:quote.reference,url:'https://checkout.paystack.com/synthetic123'});
  expect(transport).toHaveBeenCalledOnce();const [url,opts]=transport.mock.calls[0];
  expect(url).toBe('https://api.paystack.co/transaction/initialize');
  expect(JSON.parse(opts.body)).toMatchObject({email:'synthetic@example.test',amount:5000,currency:'GHS',reference:quote.reference});
  expect(await initializeRenewalCheckout({...args(),transport})).toEqual(result);expect(transport).toHaveBeenCalledOnce();
 });
 it('does not retry a checkout after ambiguous provider response, including restart',async()=>{
  const transport=vi.fn().mockRejectedValue(new Error('lost response'));
  expect((await initializeRenewalCheckout({...args(),transport})).status).toBe('checkout_unconfirmed');
  expect((await initializeRenewalCheckout({...args(),transport})).status).toBe('checkout_unconfirmed');
  expect(transport).toHaveBeenCalledOnce();
 });
 it('refuses unrelated or unsafe redirect and never initializes a second charge',async()=>{
  const transport=vi.fn().mockImplementation(async()=>new Response(JSON.stringify({status:true,data:{authorization_url:'https://evil.example/payment',reference:quote.reference}}),{status:200,headers:{'Content-Type':'application/json'}}));
  expect((await initializeRenewalCheckout({...args(),transport})).status).toBe('checkout_unconfirmed');
  expect((await initializeRenewalCheckout({...args(),transport})).status).toBe('checkout_unconfirmed');expect(transport).toHaveBeenCalledOnce();
 });
 it('refuses wrong customer or live key before calling provider',async()=>{
  const transport=vi.fn();
  await expect(initializeRenewalCheckout({...args(),customer:{...customer,id:'other'},transport})).rejects.toThrow();
  await expect(initializeRenewalCheckout({...args(),providerSecret:'sk_live_fixture_only',transport})).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
 });
});
it('does not contact checkout when the stored reservation does not bind the exact quote',async()=>{
 const transport=vi.fn().mockImplementation(async()=>ok());
 await expect(initializeRenewalCheckout({...args(),reservation:{status:'checkout_pending',requestId:id,reference:quote.reference,quoteDigest:'0'.repeat(64)},transport})).rejects.toThrow(/reservation/i);
 expect(transport).not.toHaveBeenCalled();
});
