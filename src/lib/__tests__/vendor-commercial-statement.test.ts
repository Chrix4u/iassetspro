import {describe,it,expect} from 'vitest';
import {commercialCustomerView} from '../vendor-commercial-journal';
import {commercialInvoiceStatement,commercialSettlementStatement,commercialRenewalStatement} from '../vendor-commercial-statement';
const at='2026-01-01T00:00:00.000Z',now=new Date('2026-12-10T00:00:00.000Z'),base={at,actor:'fixture-owner'};
const journal=[{...base,id:'price',kind:'price',packageId:'repairs',priceId:'v1',currency:'GHS',amount:12345,modules:['repairs']},{...base,id:'sub',kind:'subscription',customerId:'pilot',subscriptionId:'sub1',priceId:'v1',startsAt:at,endsAt:'2027-01-01T00:00:00.000Z'},{...base,id:'invoice',kind:'invoice',customerId:'pilot',subscriptionId:'sub1',invoiceId:'-invoice1',dueAt:'2027-01-01T00:00:00.000Z'},{...base,id:'pay',kind:'payment',customerId:'pilot',invoiceId:'-invoice1',reference:'private-payment-ref',currency:'GHS',amount:10000},{...base,id:'refund',kind:'refund',customerId:'pilot',invoiceId:'-invoice1',paymentReference:'private-payment-ref',reference:'private-refund-ref',currency:'GHS',amount:2500}];
describe('scoped commercial settlement statement',()=>{
 it('exports validated movements and links refunds without disclosing provider references or actors',()=>{
  const view=commercialCustomerView(journal,new Set(['pilot','other']),['pilot'],now),s=commercialSettlementStatement(view,now);
  expect(view.settlements.map(t=>[t.eventId,t.kind,t.linkedPaymentEventId,t.amount])).toEqual([['pay','payment',null,10000],['refund','refund','pay',2500]]);
  expect(s).toContain('"pilot","\'-invoice1","pay","payment","","GHS","100.00"');
  expect(s).toContain('"pilot","\'-invoice1","refund","refund","pay","GHS","25.00"');
  expect(s).not.toContain('private-payment-ref');expect(s).not.toContain('private-refund-ref');expect(s).not.toContain('fixture-owner');
  expect(commercialSettlementStatement(commercialCustomerView(journal,new Set(['pilot','other']),['other'],now),now).split('\r\n')).toHaveLength(2);
 });
});
describe('scoped commercial invoice statement',()=>{
 it('exports exact recorded amounts and formula-safe identifiers, not event actors or references',()=>{const s=commercialInvoiceStatement(commercialCustomerView(journal,new Set(['pilot']),['pilot'],now),now);expect(s).toContain('"pilot","\'-invoice1","sub1","GHS","123.45","100.00","25.00","75.00","48.45"');expect(s).toContain('operator_recorded_not_provider_verified');expect(s).not.toContain('private-payment-ref');expect(s).not.toContain('fixture-owner');expect(s.split('\r\n')).toHaveLength(3);});
 it('exports headers only for empty authorized scope',()=>{const s=commercialInvoiceStatement(commercialCustomerView(journal,new Set(['pilot','other']),['other'],now),now);expect(s.split('\r\n')).toHaveLength(2);expect(s).not.toContain('invoice1');});
});

describe('renewal follow-up worklist',()=>{
 it('lists upcoming unrenewed authorized terms without sending notices or exposing private references',()=>{
  const ids=new Set(['pilot','other']),view=commercialCustomerView(journal,ids,['pilot'],now),statement=commercialRenewalStatement(view,now);
  expect(statement).toContain('"pilot","sub1","repairs","v1","2027-01-01T00:00:00.000Z","22","review_required_not_sent"');
  expect(statement).not.toContain('fixture-owner');expect(statement).not.toContain('private-payment-ref');
  expect(commercialRenewalStatement(commercialCustomerView(journal,ids,['other'],now),now).split('\r\n')).toHaveLength(2);
  const renewed=[...journal,{...base,id:'renew',kind:'subscription',customerId:'pilot',subscriptionId:'sub2',priceId:'v1',startsAt:'2027-01-01T00:00:00.000Z',endsAt:'2028-01-01T00:00:00.000Z'}];
  expect(commercialRenewalStatement(commercialCustomerView(renewed,ids,['pilot'],now),now).split('\r\n')).toHaveLength(2);
 });
});
