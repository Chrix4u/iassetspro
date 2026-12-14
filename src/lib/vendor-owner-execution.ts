/** Worker-only owner path. Never import into the web console. The broker
 * attests an independently authenticated transaction, not a browser claim.
 * The caller must hold a trusted mutation fence through this entire callback.
 */
import type {PrismaClient} from '@prisma/client';
import {verifyOwnerLicenseAuthorization,type OwnerAuthorizationPolicy,type VerifiedOwnerAuthorization} from './vendor-owner-authorization';
import {parseRequestReceipt,type RequestReceipt} from './vendor-request-ledger';
import {parseRecoveryEvidence,verifyRecoveryArtifact,type RecoveryArtifact} from './customer-recovery-evidence';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import type {VendorCustomer} from './vendor-customer-registry';
import {executeVendorOperation} from './vendor-entitlement-service';
import {inspectRequestStatuses,type ExpectedRequestCompletion} from './vendor-request-status';
type Target={customerId:string;host:string;port:number;database:string};
type Executor={
 preview:(manifest:VerifiedOwnerAuthorization['manifest'])=>Promise<{digest:string}>;
 apply:(approval:VerifiedOwnerAuthorization)=>Promise<unknown>;
 status:(receipt:RequestReceipt,expected?:ExpectedRequestCompletion)=>Promise<string>;
};
type Guard={
 plan:CustomerInstallationPlan;activeRelease:string;recoveryEvidence:unknown;
 currentPolicy:()=>OwnerAuthorizationPolicy;
 verifyArtifact:(artifact:RecoveryArtifact)=>Promise<{sha256:string;bytes:number}>;
 assertFence:()=>Promise<void>;
 claimOnce:(approval:VerifiedOwnerAuthorization)=>Promise<void>;
 executor:Executor;
};
type Input={receipt:unknown;review:unknown;envelope:unknown;customer:VendorCustomer;target:Target;mode:'--check'|'--apply';approvedFingerprint?:string};
export async function executeOwnerLicenseJob(input:Input,deps:{withGuard:<T>(customer:VendorCustomer,run:(guard:Guard)=>Promise<T>)=>Promise<T>},now=()=>new Date()){
 if(input.mode!=='--check'&&input.mode!=='--apply')throw new Error('Explicit protected mode required');
 const receipt=parseRequestReceipt(input.receipt);
 if(receipt.draft.customerId!==input.customer.id||input.target.customerId!==input.customer.id||input.target.database!==input.customer.database||input.customer.profile!=='full')throw new Error('Protected owner execution target mismatch');
 return deps.withGuard(input.customer,async guard=>{
  const a=guard.plan.allocation;
  if(a.customerId!==input.customer.id||a.hostname!==input.customer.hostname||a.environment!==input.customer.environment||a.bootstrap.database!==input.target.database||a.bootstrap.host!==input.target.host||a.bootstrap.port!==input.target.port||a.release!==guard.activeRelease)throw new Error('Current reviewed installation mismatch');
  const verifyCurrent=()=>verifyOwnerLicenseAuthorization(input.envelope,guard.currentPolicy(),receipt,input.review,input.customer,input.target,now());
  const approved=verifyCurrent();
  const expected={authorizationType:approved.authorizationType,digest:approved.digest,approvalFingerprint:approved.approvalFingerprint,operators:approved.operators,policyRevision:approved.policyRevision,brokerId:approved.brokerId,reviewFingerprint:approved.reviewFingerprint};
  const report={requestId:receipt.id,customerId:input.customer.id,...expected};
  if(input.mode==='--apply'&&input.approvedFingerprint!==approved.approvalFingerprint)throw new Error('Exact execution fingerprint required');
  const recovery=()=>parseRecoveryEvidence(guard.recoveryEvidence,guard.plan,now(),24);
  const evidence=recovery();
  for(const artifact of evidence.manifest.artifacts)verifyRecoveryArtifact(artifact,await guard.verifyArtifact(artifact));
  const status=await guard.executor.status(receipt);
  if(status==='completed'){
   if(await guard.executor.status(receipt,expected)!=='completed')throw new Error('Prior completion differs; reconcile manually');
   return {...report,status:'already-completed' as const};
  }
  if(status!=='not-confirmed')throw new Error('Completion evidence unavailable or ambiguous');
  if((await guard.executor.preview(approved.manifest)).digest!==approved.digest)throw new Error('Reviewed plan changed; new authorization required');
  if(input.mode==='--check')return {...report,status:'ready-for-authorized-operator' as const};
  await guard.assertFence();
  recovery();
  if(verifyCurrent().approvalFingerprint!==approved.approvalFingerprint)throw new Error('Owner authority changed');
  // The concrete guard must durably claim the request before any possible write.
  // Claims cannot be cleared by browser input or an automatic retry.
  await guard.claimOnce(approved);
  await guard.assertFence();
  recovery();verifyCurrent();
  try{await guard.executor.apply(approved);}catch{
   try{if(await guard.executor.status(receipt,expected)==='completed')return {...report,status:'completed-after-reconciliation' as const};}catch{/* manual reconciliation */}
   throw new Error('Execution outcome unconfirmed; reconcile manually before any further attempt');
  }
  if(await guard.executor.status(receipt,expected)==='completed')return {...report,status:'completed' as const};
  throw new Error('Execution returned but exact completion evidence is unavailable; reconcile manually');
 });
}
export function ownerExecutionDependencies(db:PrismaClient,customer:VendorCustomer):Executor{
 return {preview:manifest=>executeVendorOperation(db,manifest,'--preview'),apply:approval=>executeVendorOperation(db,approval.manifest,'--apply',approval.digest,{authorizationType:approval.authorizationType,operators:approval.operators,requestId:approval.requestId,approvalFingerprint:approval.approvalFingerprint,expiresAt:approval.expiresAt,policyRevision:approval.policyRevision,brokerId:approval.brokerId,reviewFingerprint:approval.reviewFingerprint}),status:async(receipt,expected)=>(await inspectRequestStatuses(db,customer,[receipt],undefined,expected?new Map([[receipt.id,expected]]):undefined)).get(receipt.id)??'unavailable'};
}
