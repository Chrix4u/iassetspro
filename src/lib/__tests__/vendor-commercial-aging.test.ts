import {describe,it,expect} from 'vitest';
import {commercialAging,commercialInvoiceDetail,commercialInvoicePage,receivableBucket} from '../vendor-commercial-aging';
import {commercialCustomerView} from '../vendor-commercial-journal';
const now=new Date('2026-12-10T00:00:00.000Z'),at='2026-01-01T00:00:00.000Z',ids=new Set(['pilot','other']);
const base={at,actor:'fixture'};
const day=86400000;
const date=(days:number)=>new Date(now.getTime()-days*day).toISOString();
const events=[{...base,id:'p',kind:'price',packageId:'repairs',priceId:'p1',currency:'GHS',amount:10000,modules:['repairs']},{...base,id:'s',kind:'subscription',customerId:'pilot',subscriptionId:'s1',priceId:'p1',startsAt:at,endsAt:'2027-01-01T00:00:00.000Z'},{...base,id:'i',kind:'invoice',customerId:'pilot',subscriptionId:'s1',invoiceId:'i1',dueAt:date(31)},{...base,id:'paid',kind:'payment',customerId:'pilot',invoiceId:'i1',reference:'private-ref',currency:'GHS',amount:2000}];
const view=commercialCustomerView(events,ids,['pilot'],now);
describe('commercial aging and invoice details',()=>{
 it('uses exact elapsed day boundaries',()=>{for(const [n,b] of [[0,'not_due'],[-1,'not_due'],[0.5,'1_30'],[30,'1_30'],[31,'31_60'],[60,'31_60'],[61,'61_90'],[90,'61_90'],[91,'over_90']] as const)expect(receivableBucket(date(n),now)).toBe(b);expect(()=>receivableBucket('bad',now)).toThrow();});
 it('aggregates outstanding balances by currency without mixing currencies or fully paid invoices',()=>{const i=view.invoices[0];const sample={...view,invoices:[i,{...i,id:'usd',currency:'USD' as const,outstanding:1200,dueAt:date(0)},{...i,id:'paid',outstanding:0}]};expect(commercialAging(sample,now)).toEqual([{currency:'GHS',amounts:['0','0','8000','0','0'],total:'8000'},{currency:'USD',amounts:['1200','0','0','0','0'],total:'1200'}]);});
 it('never discloses unscoped invoice or payment references',()=>{expect(commercialInvoiceDetail(view,'other','i1',now)).toBeNull();expect(commercialInvoiceDetail(commercialCustomerView(events,ids,['other'],now),'pilot','i1',now)).toBeNull();const detail=commercialInvoiceDetail(view,'pilot','i1',now);expect(detail).toMatchObject({invoice:{outstanding:8000},price:{priceId:'p1'},bucket:'31_60'});expect(JSON.stringify(detail)).not.toContain('private-ref');});
 it('paginates deterministically rather than truncating the invoice register',()=>{const rows=Array.from({length:51},(_,n)=>({...view.invoices[0],id:'i'+String(n).padStart(2,'0')})).reverse(),v={...view,invoices:rows};expect(commercialInvoicePage(v,0).rows[0].id).toBe('i00');expect(commercialInvoicePage(v,25).rows[0].id).toBe('i25');expect(commercialInvoicePage(v,50).rows).toHaveLength(1);for(const n of [-1,1,75,NaN])expect(()=>commercialInvoicePage(v,n)).toThrow();});
});
