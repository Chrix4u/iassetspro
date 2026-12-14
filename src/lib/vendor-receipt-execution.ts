import type {PrismaClient} from '@prisma/client';
import {parseRequestReceipt} from './vendor-request-ledger';
import {verifyVendorLicenseApproval,type ApprovalAuthority} from './vendor-license-approval';
import {executeVendorOperation} from './vendor-entitlement-service';
import {inspectRequestStatuses,type ExpectedRequestCompletion} from './vendor-request-status';
import type {VendorCustomer} from './vendor-customer-registry';

type Target={host:string;port:number;database:string};
type Dependencies={
 preview: (manifest:ReturnType<typeof verifyVendorLicenseApproval>['manifest'])=>Promise<{digest:string}>;
 apply: (approval:ReturnType<typeof verifyVendorLicenseApproval>)=>Promise<unknown>;
 beforeApply?: (approval:ReturnType<typeof verifyVendorLicenseApproval>)=>Promise<void>;
 status: (receipt:ReturnType<typeof parseRequestReceipt>,expected?:ExpectedRequestCompletion)=>Promise<string>;
};
/** Separate operator worker, never imported by the web console. No retries or automatic approval. */
export async function executeReviewedReceipt(input:{receipt:unknown;envelope:unknown;authorities:ApprovalAuthority[];customer:VendorCustomer;target:Target;mode:'--check'|'--apply';approvedFingerprint?:string},deps:Dependencies,now=()=>new Date()){
 const receipt=parseRequestReceipt(input.receipt);
 const approved=verifyVendorLicenseApproval(input.envelope,input.authorities,input.customer,input.target,now(),receipt);
 if(!approved.requestId||approved.requestId!==receipt.id)throw new Error('Receipt-bound approval required');
 const expected={digest:approved.digest,approvalFingerprint:approved.approvalFingerprint,operators:approved.operators};
 const report={requestId:receipt.id,customerId:input.customer.id,...expected};
 if(input.mode!=='--check'&&input.mode!=='--apply')throw new Error('Explicit execution mode required');
 if(input.mode==='--apply'&&input.approvedFingerprint!==approved.approvalFingerprint)throw new Error('Exact execution fingerprint required');
 const status=await deps.status(receipt);
 if(status==='completed'){
  if(await deps.status(receipt,expected)!=='completed')throw new Error('Prior completion differs from this approval; reconcile manually');
  return {...report,status:'already-completed' as const};
 }
 if(status!=='not-confirmed')throw new Error('Completion evidence unavailable or ambiguous; reconcile manually');
 const preview=await deps.preview(approved.manifest);
 if(preview.digest!==approved.digest)throw new Error('Reviewed plan changed; new approval required');
 if(input.mode==='--check')return {...report,status:'ready-for-authorized-operator' as const};
 // A refused preflight is not an attempted write. Do not reconcile it as one.
 await deps.beforeApply?.(approved);
 if(now().getTime()>=Date.parse(approved.expiresAt))throw new Error('Approval expired before execution');
 // A successful write followed by a lost response is possible. Never retry the write.
 try{await deps.apply(approved);}catch{
  try{if(await deps.status(receipt,expected)==='completed')return {...report,status:'completed-after-reconciliation' as const};}catch{/* manual reconciliation */}
  throw new Error('Execution outcome unconfirmed; reconcile manually before any further attempt');
 }
 try{if(await deps.status(receipt,expected)==='completed')return {...report,status:'completed' as const};}catch{/* manual reconciliation */}
 throw new Error('Execution returned but exact completion evidence is unavailable; reconcile manually');
}
export function reviewedReceiptDependencies(db:PrismaClient,customer:VendorCustomer):Dependencies{
 return {
  preview:manifest=>executeVendorOperation(db,manifest,'--preview'),
  apply:approval=>executeVendorOperation(db,approval.manifest,'--apply',approval.digest,{operators:approval.operators,approvalFingerprint:approval.approvalFingerprint,expiresAt:approval.expiresAt,requestId:approval.requestId}),
  status:async(receipt,expected)=>(await inspectRequestStatuses(db,customer,[receipt],undefined,expected?new Map([[receipt.id,expected]]):undefined)).get(receipt.id)??'unavailable',
 };
}
