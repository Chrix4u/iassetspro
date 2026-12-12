import {describe,it,expect,vi} from 'vitest';
import {prepareCommercialAppend,executeCommercialAppend,type CommercialAppendOperations} from '../vendor-commercial-append';
const now=new Date('2026-12-10T12:00:00.000Z'),at='2026-12-10T00:00:00.000Z',customers=new Set(['fixture']),actor='fixture-owner',reference='review-fixture';
const event={id:'p',kind:'price',actor,at,packageId:'repairs',priceId:'v1',currency:'GHS',amount:10000,modules:['repairs']};
function fixture(){let current:Buffer=Buffer.from('[]');const ops:CommercialAppendOperations={readCurrent:vi.fn(()=>current),retainReview:vi.fn(),replaceCurrent:vi.fn((_sha,next)=>{current=next;})};return {ops,get:()=>current,set:(v:Buffer)=>{current=v;}};}
describe('reviewed owner commercial append',()=>{
 it('preview binds exact baseline bytes, event, actor and approval reference without writing',()=>{const {ops}=fixture();const r=executeCommercialAppend(event,customers,actor,reference,'--preview',ops,undefined,now);expect(r.status).toBe('commercial_append_review');expect(ops.retainReview).not.toHaveBeenCalled();expect(ops.replaceCurrent).not.toHaveBeenCalled();expect(prepareCommercialAppend(Buffer.from('[ ]'),event,customers,actor,reference,now).review.reviewDigest).not.toBe(r.reviewDigest);expect(prepareCommercialAppend(Buffer.from('[]'),{...event,amount:200},customers,actor,reference,now).review.reviewDigest).not.toBe(r.reviewDigest);});
 it('reviews actual target, price, term and exact before/after balance for the entire transaction lifecycle',()=>{
  const {ops,get}=fixture(),base={actor,at},end='2027-01-10T00:00:00.000Z';
  const entries=[event,{...base,id:'s',kind:'subscription',customerId:'fixture',subscriptionId:'s1',priceId:'v1',startsAt:at,endsAt:end},{...base,id:'i',kind:'invoice',customerId:'fixture',subscriptionId:'s1',invoiceId:'i1',dueAt:end},{...base,id:'pay',kind:'payment',customerId:'fixture',invoiceId:'i1',currency:'GHS',amount:6000,reference:'private-payment-ref'},{...base,id:'refund',kind:'refund',customerId:'fixture',invoiceId:'i1',currency:'GHS',amount:1000,reference:'private-refund-ref',paymentReference:'private-payment-ref'}];
  const impacts:unknown[]=[];
  for(const e of entries){
   const count=JSON.parse(get().toString()).length,r=executeCommercialAppend(e,customers,actor,reference,'--preview',ops,undefined,now);
   if(r.status!=='commercial_append_review')throw new Error('Preview required');
   impacts.push(r.impact);expect(JSON.parse(get().toString())).toHaveLength(count);expect(JSON.stringify(r.impact)).not.toContain('private-payment-ref');expect(JSON.stringify(r.impact)).not.toContain('private-refund-ref');
   expect(executeCommercialAppend(e,customers,actor,reference,'--apply',ops,r.reviewDigest,now).status).toBe('commercial_append_committed');
  }
  expect(impacts[0]).toMatchObject({kind:'price',price:{packageId:'repairs',priceId:'v1',currency:'GHS',amountMinor:10000}});
  expect(impacts[1]).toMatchObject({kind:'subscription',subscription:{customerId:'fixture',subscriptionId:'s1',endsAt:end,price:{amountMinor:10000}}});
  expect(impacts[2]).toMatchObject({kind:'invoice',invoiceId:'i1',amountMinor:10000,before:null,after:{outstandingMinor:10000}});
  expect(impacts[3]).toMatchObject({kind:'payment',amountMinor:6000,before:{outstandingMinor:10000},after:{outstandingMinor:4000},providerVerificationPerformed:false});
  expect(impacts[4]).toMatchObject({kind:'refund',amountMinor:1000,before:{outstandingMinor:4000},after:{outstandingMinor:5000},providerVerificationPerformed:false});
  expect(JSON.parse(get().toString())).toHaveLength(5);expect(ops.retainReview).toHaveBeenCalledTimes(5);expect(ops.replaceCurrent).toHaveBeenCalledTimes(5);
 });
 it('refuses unauthorized actor, invalid records and stale approvals before writes',()=>{const {ops}=fixture();for(const e of [{...event,actor:'other'},{...event,amount:-1}])expect(()=>executeCommercialAppend(e,customers,actor,reference,'--preview',ops,undefined,now)).toThrow();expect(()=>executeCommercialAppend(event,customers,actor,reference,'--apply',ops,'f'.repeat(64),now)).toThrow(/digest/);expect(ops.retainReview).not.toHaveBeenCalled();});
 it('retains reviewed exact snapshots before one write and rejects duplicate events',()=>{const {ops,get}=fixture(),r=executeCommercialAppend(event,customers,actor,reference,'--preview',ops,undefined,now);expect(executeCommercialAppend(event,customers,actor,reference,'--apply',ops,r.reviewDigest,now).status).toBe('commercial_append_committed');expect(JSON.parse(get().toString())).toEqual([event]);expect(ops.retainReview).toHaveBeenCalledOnce();expect(ops.replaceCurrent).toHaveBeenCalledOnce();expect(()=>executeCommercialAppend(event,customers,actor,reference,'--apply',ops,r.reviewDigest,now)).toThrow(/Duplicate/);});
 it('refuses changed baseline after retention without attempting replacement',()=>{const {ops,set}=fixture(),r=executeCommercialAppend(event,customers,actor,reference,'--preview',ops,undefined,now);ops.retainReview=()=>set(Buffer.from('[ ]'));expect(()=>executeCommercialAppend(event,customers,actor,reference,'--apply',ops,r.reviewDigest,now)).toThrow(/uncertain/);expect(ops.replaceCurrent).not.toHaveBeenCalled();});
 it('reconciles an observed commit after write error, never retries an uncertain result',()=>{for(const observed of [true,false]){const {ops,set}=fixture(),r=executeCommercialAppend(event,customers,actor,reference,'--preview',ops,undefined,now);ops.replaceCurrent=vi.fn((_sha,next)=>{if(observed)set(next);throw Error('fixture');});const run=()=>executeCommercialAppend(event,customers,actor,reference,'--apply',ops,r.reviewDigest,now);if(observed)expect(run().status).toBe('commercial_append_observed_after_error');else expect(run).toThrow(/do not retry/);expect(ops.replaceCurrent).toHaveBeenCalledOnce();}});
});
