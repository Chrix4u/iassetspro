import {describe,it,expect,vi} from 'vitest';
import {prepareCommercialPaymentEvidence} from '../vendor-commercial-payment-evidence';
import {commercialApprovalContext} from '../vendor-commercial-approval';
import type {CommercialEvent} from '../vendor-commercial-journal';
import type {VendorCustomer} from '../vendor-customer-registry';
const at='2026-12-10T00:00:00.000Z',now=new Date('2026-12-12T12:00:00.000Z'),end='2027-01-01T00:00:00.000Z',base={at,actor:'fixture'};
const price:CommercialEvent={...base,id:'p',kind:'price',packageId:'repairs',priceId:'p1',currency:'GHS',amount:10000,modules:['repairs']};
const events=[price,{...base,id:'s',kind:'subscription',customerId:'pilot',subscriptionId:'s1',priceId:'p1',startsAt:at,endsAt:end},{...base,id:'i',kind:'invoice',customerId:'pilot',subscriptionId:'s1',invoiceId:'i1',dueAt:end}];
const event:CommercialEvent={...base,id:'receipt',kind:'payment',customerId:'pilot',invoiceId:'i1',reference:'ref1',currency:'GHS',amount:10000};
const registry:VendorCustomer[]=[{id:'pilot',companyId:'pilot',database:'pilot_db',hostname:'pilot.invalid',environment:'staging',profile:'full'}];
const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v));
const policy={version:1,provider:'paystack',environment:'test',customerId:'pilot',invoiceId:'i1',reference:'ref1',currency:'GHS',amountMinor:10000,approvalReference:'review'};
const credentials={provider:'paystack',secret:'sk_test_fixture_only'};
const input={policy:bytes(policy),credentials:bytes(credentials)};
const response={status:true,data:{status:'success',domain:'test',reference:'ref1',currency:'GHS',amount:10000,customer:{email:'private@example.test'}}};
const fake=(raw:unknown,status=200)=>vi.fn<typeof fetch>(async()=>new Response(JSON.stringify(raw),{status,headers:{'content-type':'application/json'}}));
const prepare=(e:CommercialEvent=event,mode:unknown='provider_verified',inputs:typeof input|null=input,customers=registry)=>prepareCommercialPaymentEvidence(bytes(events),e,'review',mode,customers,inputs,now);
describe('signed receipt evidence binding',()=>{
 it('requires a deliberate receipt evidence choice',async()=>{
  expect(()=>prepareCommercialPaymentEvidence(bytes(events),event,'review',undefined,registry,null,now)).toThrow();
  expect(()=>prepare(event,'provider_verified',null)).toThrow();
  expect(()=>prepare(event,'manual_attested',input)).toThrow();
  expect(prepareCommercialPaymentEvidence(bytes(events),price,'review',undefined,registry,null,now)).toBeNull();
  expect(()=>prepare(price,'provider_verified')).toThrow();
  expect(await prepare(event,'manual_attested',null)!.verify()).toEqual({kind:'manual_attested',providerVerified:false,bankSettlementVerified:false});
 });
 it('binds the exact receipt, approval reference, environment and configuration to signed context',()=>{
  const p=prepare()!,context=(e:Buffer)=>commercialApprovalContext(bytes(registry),bytes({fixture:true}),e);
  for(const mutation of [{amountMinor:9999},{currency:'USD'},{reference:'different'},{invoiceId:'different'},{customerId:'other'},{approvalReference:'other'},{environment:'live'}])expect(()=>prepare(event,'provider_verified',{...input,policy:bytes({...policy,...mutation})})).toThrow();
  expect(()=>prepare(event,'provider_verified',input,[{...registry[0],environment:'production'}])).toThrow();
  expect(context(p.context)).not.toBe(context(prepare(event,'manual_attested',null)!.context));
  expect(context(p.context)).not.toBe(context(prepare(event,'provider_verified',{...input,credentials:bytes({...credentials,secret:'sk_test_fixture_rotated'})})!.context));
 });
 it('performs a fresh read-only provider lookup and retains sanitized evidence',async()=>{
  const p=prepare()!,f=fake(response);
  expect(await p.verify(f)).toMatchObject({kind:'provider_verified',providerVerified:true,bankSettlementVerified:false,provider:'paystack',environment:'test',environmentEvidence:'provider_response'});
  expect(await p.verify(f)).not.toHaveProperty('expectation');
  expect(f).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(await p.verify(f))).not.toContain('private@example.test');
  expect(JSON.stringify(await p.verify(f))).not.toContain(credentials.secret);
 });
 it('fails closed when the provider no longer confirms the exact payment',async()=>{
  for(const f of [fake({...response,data:{...response.data,status:'pending'}}),fake({...response,data:{...response.data,amount:9999}}),fake({},500)])await expect(prepare()!.verify(f)).rejects.toThrow('Provider payment not confirmed');
 });
});
