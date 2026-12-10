import {createHash} from 'node:crypto';
import {projectCommercialJournal,type CommercialEvent} from './vendor-commercial-journal';
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export type CommercialAppendReview={version:1;baselineSha256:string;nextSha256:string;eventId:string;actor:string;kind:CommercialEvent['kind'];approvalReference:string;reviewDigest:string};
export function prepareCommercialAppend(baseline:Buffer,raw:unknown,customerIds:ReadonlySet<string>,approvedActor:string,approvalReference:string,now=new Date()){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(approvedActor)||! /^[A-Za-z0-9_-]{1,128}$/.test(approvalReference)||baseline.length>16*1024*1024)throw new Error('Reviewed actor and reference required');
 const journal:unknown=JSON.parse(baseline.toString('utf8'));
 projectCommercialJournal(journal,customerIds,now);
 if(!Array.isArray(journal)||!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Exact event required');
 const event=raw as CommercialEvent;
 if(event.actor!==approvedActor)throw new Error('Event actor differs from reviewed identity');
 const next=[...journal,event];
 const projection=projectCommercialJournal(next,customerIds,now);
 const bytes=Buffer.from(JSON.stringify(next,null,2)+'\n');
 if(bytes.length>16*1024*1024)throw new Error('Journal capacity exceeded');
 const body={version:1 as const,baselineSha256:hash(baseline),nextSha256:hash(bytes),eventId:event.id,actor:event.actor,kind:event.kind,approvalReference};
 const review:CommercialAppendReview={...body,reviewDigest:hash(JSON.stringify(body))};
 return {review,bytes,projection};
}
export type CommercialAppendOperations={
 readCurrent:()=>Buffer;
 retainReview:(review:CommercialAppendReview,baseline:Buffer,next:Buffer)=>void;
 replaceCurrent:(baselineSha256:string,next:Buffer)=>void;
};
export function executeCommercialAppend(raw:unknown,customerIds:ReadonlySet<string>,actor:string,reference:string,mode:'--preview'|'--apply',ops:CommercialAppendOperations,approved?:string,now=new Date()){
 const baseline=ops.readCurrent(),{review,bytes,projection}=prepareCommercialAppend(baseline,raw,customerIds,actor,reference,now);
 if(mode!=='--preview'&&mode!=='--apply'||mode==='--apply'&&approved!==review.reviewDigest)throw new Error('Exact reviewed append digest required');
 if(mode==='--preview')return {...review,status:'commercial_append_review' as const,invoiceCount:projection.invoices.length,subscriptionCount:projection.subscriptions.length};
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
