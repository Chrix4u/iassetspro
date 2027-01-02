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

import {createHmac} from 'node:crypto';
import {autoRenewalPolicySigningBytes} from '../vendor-auto-renewal-policy';
import {executeSandboxAutoRenewal} from '../vendor-auto-renewal-job';
const approver=generateKeyPairSync('ed25519');
const authorities={requester:{id:'commercial-owner',key:key.publicKey},approver:{id:'independent-owner',key:approver.publicKey}};
const autoPolicy={version:1,revision:quote.policyRevision,environment:'test',provider:'paystack',customerId:customer.id,companyId:customer.companyId,actorId:'fixture-actor',currency:'GHS',maxAmountMinor:10000,allowedModules:['repairs'],allowedMonths:[3],issuedAt:'2027-01-01T00:00:00.000Z',expiresAt:'2027-01-02T00:00:00.000Z'};
const bytes=autoRenewalPolicySigningBytes(autoPolicy),authorization={policy:autoPolicy,signatures:[{id:authorities.requester.id,signature:sign(null,bytes,key.privateKey).toString('base64')},{id:authorities.approver.id,signature:sign(null,bytes,approver.privateKey).toString('base64')}]};
const event=Buffer.from(JSON.stringify({event:'charge.success',data:{reference:quote.reference,amount:5000,currency:'GHS',domain:'test',status:'success'}})), timestamp=Math.floor(now.getTime()/1000),secret='whsec_fixture_only_signing_secret',keyId='whk_fixture';
const signature='t='+timestamp+',v1='+keyId+':'+createHmac('sha512',secret).update(String(timestamp)+'.').update(event).digest('hex');
const signing={keys:[{id:keyId,secret}]};
const snapshot={customer,companyName:'Fixture',observedAt:now.toISOString(),modules:[{code:'repairs',core:false,allowed:true,vendorAuthorized:true,licensed:true,operational:true,requiresReview:false,validFrom:new Date(request.items[0].validFrom),validUntil:new Date(request.items[0].validUntil)}]};
function fixture(reserved=true){
 let current:Buffer=journal;
 const assertRecoveryAndFence=vi.fn(async()=>{}),preview=vi.fn(async()=>({digest:'d'.repeat(64)})),apply=vi.fn(async()=>{}),observeCompletion=vi.fn(async()=>true);
 const ops={readCurrent:()=>current,retainReview:vi.fn(),replaceCurrent:vi.fn((_baseline:string,next:Buffer)=>{current=next;})};
 const guard={sandboxOnly:true as const,actorId:'fixture-actor',assertRecoveryAndFence,preview,apply,observeCompletion,commercial:ops,loadCurrent:async()=>({request:reserved?{...request,status:'checkout_pending' as const}:request,reservation:reserved?reservation:null,snapshot})};
 const deps={withProtectedGuard:async<T>(callback:(g:typeof guard)=>Promise<T>)=>callback(guard)};
 const transport=vi.fn().mockImplementation(async()=>new Response(JSON.stringify({status:true,data:{status:'success',reference:quote.reference,domain:'test',currency:'GHS',amount:5000}}),{status:200,headers:{'content-type':'application/json'}}));
 return {guard,ops,deps,transport};
}
async function initialized(){
 const a=args();await initializeRenewalCheckout({...a,transport:vi.fn().mockImplementation(async()=>ok())});return a;
}
describe('sandbox payment-to-renewal protected orchestration',()=>{
 it('verifies provider, appends exact settlement then applies exact protected renewal once',async()=>{
  const a=await initialized(),f=fixture(),eventInput={...a,authorization,authorities,webhook:event,signature,signing,transport:f.transport};
  const result=await executeSandboxAutoRenewal(eventInput,f.deps);
  expect(result.status).toBe('completed');expect(f.ops.replaceCurrent).toHaveBeenCalledOnce();expect(f.guard.apply).toHaveBeenCalledOnce();
  const recorded=JSON.parse(f.ops.readCurrent().toString('utf8')).at(-1);
  expect(recorded).toMatchObject({kind:'payment',reference:quote.reference,amount:5000,customerId:'customer',invoiceId:'invoice'});
  expect(f.ops.replaceCurrent.mock.invocationCallOrder[0]).toBeLessThan(f.guard.apply.mock.invocationCallOrder[0]);
  expect((await executeSandboxAutoRenewal(eventInput,f.deps)).status).toBe('already_completed');
  expect(f.ops.replaceCurrent).toHaveBeenCalledOnce();expect(f.guard.apply).toHaveBeenCalledOnce();
 });
 it('refuses payment mismatch without an append or grant',async()=>{
  const a=await initialized(),f=fixture();f.transport.mockImplementation(async()=>new Response(JSON.stringify({status:true,data:{status:'success',reference:quote.reference,domain:'test',currency:'GHS',amount:4999}}),{status:200,headers:{'content-type':'application/json'}}));
  expect((await executeSandboxAutoRenewal({...a,authorization,authorities,webhook:event,signature,signing,transport:f.transport},f.deps)).status).toBe('payment_unconfirmed');
  expect(f.ops.replaceCurrent).not.toHaveBeenCalled();expect(f.guard.apply).not.toHaveBeenCalled();
 });
 it('holds after uncertain grant and never repeats the settlement or apply',async()=>{
  const a=await initialized(),f=fixture();f.guard.apply.mockRejectedValueOnce(new Error('lost result'));f.guard.observeCompletion.mockResolvedValue(false);
  const input={...a,authorization,authorities,webhook:event,signature,signing,transport:f.transport};
  expect((await executeSandboxAutoRenewal(input,f.deps)).status).toBe('reconciliation_required');
  expect((await executeSandboxAutoRenewal(input,f.deps)).status).toBe('reconciliation_required');expect(f.ops.replaceCurrent).toHaveBeenCalledOnce();expect(f.guard.apply).toHaveBeenCalledOnce();
 });
});
it('does not verify or fulfill a payment without authoritative checkout_pending evidence',async()=>{
 const a=await initialized(),f=fixture(false);
 await expect(executeSandboxAutoRenewal({...a,authorization,authorities,webhook:event,signature,signing,transport:f.transport},f.deps)).rejects.toThrow(/reservation/i);
 expect(f.transport).not.toHaveBeenCalled();expect(f.guard.apply).not.toHaveBeenCalled();expect(f.ops.replaceCurrent).not.toHaveBeenCalled();
});
