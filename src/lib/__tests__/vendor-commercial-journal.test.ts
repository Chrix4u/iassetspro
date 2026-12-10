import {describe,it,expect} from 'vitest';
import {projectCommercialJournal,commercialCustomerView,commercialPortfolio,formatMinorUnits,type CommercialEvent} from '../vendor-commercial-journal';
const at='2026-12-10T00:00:00.000Z',end='2027-01-10T00:00:00.000Z',now=new Date('2026-12-10T12:00:00.000Z');
const ids=new Set(['a','b']),b={at,actor:'fixture-owner'};
const price:CommercialEvent={...b,id:'p',kind:'price',packageId:'repairs',priceId:'price1',currency:'GHS',amount:10000,modules:['repairs','maintenance_requests','work_orders']};
const sub:CommercialEvent={...b,id:'s',kind:'subscription',customerId:'a',subscriptionId:'sub1',priceId:'price1',startsAt:at,endsAt:end};
const invoice:CommercialEvent={...b,id:'i',kind:'invoice',customerId:'a',subscriptionId:'sub1',invoiceId:'inv1',dueAt:end};
const pay:CommercialEvent={...b,id:'pay',kind:'payment',customerId:'a',invoiceId:'inv1',reference:'receipt1',currency:'GHS',amount:6000};
const refund:CommercialEvent={...b,id:'refund',kind:'refund',customerId:'a',invoiceId:'inv1',paymentReference:'receipt1',reference:'refund1',currency:'GHS',amount:1000};
const base=[price,sub,invoice];
describe('independent commercial journal',()=>{
 it('projects immutable price, subscription, invoice, partial payment and linked refund',()=>{const p=projectCommercialJournal([...base,pay,refund],ids,now);expect(p.invoices[0]).toMatchObject({amount:10000,paid:6000,refunded:1000,outstanding:5000,status:'partial'});expect(p.subscriptions[0].status).toBe('active');});
 it('never infers revenue from a license or subscription',()=>{expect(projectCommercialJournal([price,sub],ids,now).invoices).toEqual([]);expect(projectCommercialJournal(base,ids,now).invoices[0].paid).toBe(0);});
 it('rejects duplicates, cross-customer settlements, currency mismatch and overpayment',()=>{for(const bad of [pay,{...pay,id:'other',customerId:'b'},{...pay,id:'other',currency:'USD'},{...pay,id:'other',reference:'receipt2',amount:5000}])expect(()=>projectCommercialJournal([...base,pay,bad],ids,now)).toThrow();});
 it('rejects excessive and unrelated refunds, overlapping subscriptions, mutable prices',()=>{for(const bad of [{...refund,amount:6001},{...refund,paymentReference:'other'},{...sub,id:'other',subscriptionId:'sub2'},{...price,id:'other',amount:20}])expect(()=>projectCommercialJournal([...base,pay,bad],ids,now)).toThrow();});
 it('scopes private customer financial records and preserves historical pricing',()=>{const p=commercialCustomerView([...base,pay,{...price,id:'p2',priceId:'price2',amount:20000}],ids,['a'],now);expect(p.invoices[0].amount).toBe(10000);expect(commercialCustomerView([...base,pay],ids,['b'],now).invoices).toEqual([]);});
 it('rejects unknown customers, fractional amounts, extra fields and future events',()=>{for(const bad of [{...sub,customerId:'unknown'},{...pay,amount:1.5},{...pay,extra:true},{...pay,at:end}])expect(()=>projectCommercialJournal([...base,bad],ids,now)).toThrow();});
});

describe('commercial reporting',()=>{
 it('keeps currencies separate and calculates recorded receipts net of refunds',()=>{
  const usd={...price,id:'p-usd',priceId:'usd',packageId:'pm',currency:'USD',amount:25000},s2={...sub,id:'s-usd',subscriptionId:'s-usd',priceId:'usd',customerId:'b'},i2={...invoice,id:'i-usd',invoiceId:'i-usd',subscriptionId:'s-usd',customerId:'b'};
  const view=commercialCustomerView([...base,pay,refund,usd,s2,i2],ids,'all',now),r=commercialPortfolio(view,now);
  expect(r.totals).toEqual([{currency:'GHS',invoiced:'10000',paid:'6000',refunded:'1000',netReceived:'5000',outstanding:'5000'},{currency:'USD',invoiced:'25000',paid:'0',refunded:'0',netReceived:'0',outstanding:'25000'}]);
  expect(formatMinorUnits('900719925474099900')).toBe('9007199254740999.00');expect(formatMinorUnits('5')).toBe('0.05');
 });
 it('reports approaching expiration and suppresses only a contiguous renewal of the same package',()=>{
  const soon={...sub,endsAt:'2026-12-20T00:00:00.000Z'},renew={...sub,id:'renew',subscriptionId:'renew',startsAt:soon.endsAt,endsAt:end};
  expect(commercialPortfolio(commercialCustomerView([price,soon],ids,'all',now),now).renewals.map(s=>s.subscriptionId)).toEqual(['sub1']);
  expect(commercialPortfolio(commercialCustomerView([price,soon,renew],ids,'all',now),now).renewals).toEqual([]);
 });
});
