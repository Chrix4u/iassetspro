import {createHash} from 'node:crypto';
import {projectCommercialJournal,type CommercialEvent} from './vendor-commercial-journal';
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export type CommercialAppendReview={version:1;baselineSha256:string;nextSha256:string;eventId:string;actor:string;kind:CommercialEvent['kind'];approvalReference:string;reviewDigest:string};
type Projection=ReturnType<typeof projectCommercialJournal>;
/** Review the exact financial consequence without changing the journal or issuing payment instructions. */
function commercialImpact(event:CommercialEvent,before:Projection,after:Projection){
 const pricing=(priceId:string)=>{const p=after.prices.find(p=>p.priceId===priceId);if(!p)throw new Error('Price evidence missing');return {packageId:p.packageId,priceId:p.priceId,currency:p.currency,amountMinor:p.amount,modules:p.modules};};
 const subscription=(id:string)=>{const s=after.subscriptions.find(s=>s.subscriptionId===id);if(!s)throw new Error('Subscription evidence missing');return {customerId:s.customerId,subscriptionId:s.subscriptionId,startsAt:s.startsAt,endsAt:s.endsAt,status:s.status,price:pricing(s.priceId)};};
 const balance=(i:Projection['invoices'][number])=>({currency:i.currency,invoicedMinor:i.amount,paidMinor:i.paid,refundedMinor:i.refunded,outstandingMinor:i.outstanding,status:i.status});
 if(event.kind==='price')return {kind:event.kind,price:pricing(event.priceId)};
 if(event.kind==='subscription')return {kind:event.kind,subscription:subscription(event.subscriptionId)};
 const invoice=after.invoices.find(i=>i.id===event.invoiceId);if(!invoice)throw new Error('Invoice evidence missing');
 const previous=before.invoices.find(i=>i.id===invoice.id);
 return {kind:event.kind,customerId:invoice.customerId,invoiceId:invoice.id,dueAt:invoice.dueAt,subscription:subscription(invoice.subscriptionId),amountMinor:event.kind==='invoice'?invoice.amount:event.amount,before:previous?balance(previous):null,after:balance(invoice),providerVerificationPerformed:false};
}
export function prepareCommercialAppend(baseline:Buffer,raw:unknown,customerIds:ReadonlySet<string>,approvedActor:string,approvalReference:string,now=new Date()){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(approvedActor)||! /^[A-Za-z0-9_-]{1,128}$/.test(approvalReference)||baseline.length>16*1024*1024)throw new Error('Reviewed actor and reference required');
 const journal:unknown=JSON.parse(baseline.toString('utf8'));
 const before=projectCommercialJournal(journal,customerIds,now);
 if(!Array.isArray(journal)||!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Exact event required');
 const event=raw as CommercialEvent;
 if(event.actor!==approvedActor)throw new Error('Event actor differs from reviewed identity');
 const next=[...journal,event];
 const projection=projectCommercialJournal(next,customerIds,now);
 const bytes=Buffer.from(JSON.stringify(next,null,2)+'\n');
 if(bytes.length>16*1024*1024)throw new Error('Journal capacity exceeded');
 const body={version:1 as const,baselineSha256:hash(baseline),nextSha256:hash(bytes),eventId:event.id,actor:event.actor,kind:event.kind,approvalReference};
 const review:CommercialAppendReview={...body,reviewDigest:hash(JSON.stringify(body))};
 return {review,bytes,projection,impact:commercialImpact(event,before,projection)};
}
export type CommercialAppendOperations={
 readCurrent:()=>Buffer;
 retainReview:(review:CommercialAppendReview,baseline:Buffer,next:Buffer)=>void;
 replaceCurrent:(baselineSha256:string,next:Buffer)=>void;
};
export function executeCommercialAppend(raw:unknown,customerIds:ReadonlySet<string>,actor:string,reference:string,mode:'--preview'|'--apply',ops:CommercialAppendOperations,approved?:string,now=new Date()){
 const baseline=ops.readCurrent(),{review,bytes,projection,impact}=prepareCommercialAppend(baseline,raw,customerIds,actor,reference,now);
 if(mode!=='--preview'&&mode!=='--apply'||mode==='--apply'&&approved!==review.reviewDigest)throw new Error('Exact reviewed append digest required');
 if(mode==='--preview')return {...review,status:'commercial_append_review' as const,impact,invoiceCount:projection.invoices.length,subscriptionCount:projection.subscriptions.length};
 // Caller holds an exclusive writer lock. Retain both exact snapshots BEFORE any commit.
 ops.retainReview(review,baseline,bytes);
 try{
  if(hash(ops.readCurrent())!==review.baselineSha256)throw new Error('Commercial baseline changed');
  ops.replaceCurrent(review.baselineSha256,bytes);
 }catch{
  // Never repeat a failed write. The reviewed snapshots permit manual reconciliation.
  try{if(hash(ops.readCurrent())===review.nextSha256)return {...review,status:'commercial_append_observed_after_error' as const};}catch{/* uncertain */}
  throw new Error('Commercial append refused or uncertain; reconcile retained snapshots; do not retry');
 }
 if(hash(ops.readCurrent())!==review.nextSha256)throw new Error('Commercial commit readback differs; reconcile retained snapshots');
 return {...review,status:'commercial_append_committed' as const};
}
