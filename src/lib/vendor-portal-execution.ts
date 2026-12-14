/** Protected worker orchestration only. Never import into the browser console.
 * The trusted worker supplies the guard, current installation evidence and DB
 * dependencies. A saved request, browser session or a checked box is not authority.
 */
import {parseApprovalHandoff} from './vendor-approval-handoff';
import {verifyVendorLicenseApproval,type ApprovalAuthority} from './vendor-license-approval';
import {executeReviewedReceipt} from './vendor-receipt-execution';
import {parseRecoveryEvidence,verifyRecoveryArtifact,type RecoveryArtifact} from './customer-recovery-evidence';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import type {VendorCustomer} from './vendor-customer-registry';

type Target={host:string;port:number;database:string};
type Input={
 handoff:unknown;
 customer:VendorCustomer;
 target:Target;
 mode:'--check'|'--apply';
 approvedFingerprint?:string;
};
type GuardedInstallation={
 plan:CustomerInstallationPlan;
 activeRelease:string;
 recoveryEvidence:unknown;
 authorities:ApprovalAuthority[];
 verifyArtifact:(artifact:RecoveryArtifact)=>Promise<{sha256:string;bytes:number}>;
 assertDrained:()=>Promise<void>;
 executor:Parameters<typeof executeReviewedReceipt>[1];
};
type WorkerDependencies={
 // The concrete worker must acquire a trusted per-installation deployment /
 // mutation fence and hold it until this callback returns, including on error.
 // Browser-provided paths, authorities, connection strings and evidence are forbidden.
 withGuard:<T>(customer:VendorCustomer,run:(guard:GuardedInstallation)=>Promise<T>)=>Promise<T>;
};
const maxRecoveryAgeHours=24;

export async function executePortalLicenseJob(input:Input,deps:WorkerDependencies,now=()=>new Date()){
 if(input.mode!=='--check'&&input.mode!=='--apply')throw new Error('Explicit protected execution mode required');
 const handoff=parseApprovalHandoff(input.handoff);
 if(handoff.receipt.draft.customerId!==input.customer.id||handoff.receipt.draft.environment!==input.customer.environment||
  handoff.receipt.draft.manifest.companyId!==input.customer.companyId||handoff.receipt.draft.manifest.database!==input.customer.database||
  input.customer.profile!=='full'||input.target.database!==input.customer.database)throw new Error('Protected execution target mismatch');
 if(input.mode==='--apply'&&input.approvedFingerprint!==handoff.fingerprint)throw new Error('Exact operator-approved fingerprint required');
 return deps.withGuard(input.customer,async guard=>{
  const a=guard.plan.allocation;
  if(a.customerId!==input.customer.id||a.hostname!==input.customer.hostname||a.environment!==input.customer.environment||
   a.bootstrap.database!==input.customer.database||a.bootstrap.host!==input.target.host||a.bootstrap.port!==input.target.port||
   a.release!==guard.activeRelease)throw new Error('Current reviewed installation mismatch');
  const approved=verifyVendorLicenseApproval(handoff.envelope,guard.authorities,input.customer,input.target,now(),handoff.receipt);
  if(approved.requestId!==handoff.receipt.id||approved.approvalFingerprint!==handoff.fingerprint||approved.expiresAt!==handoff.expiresAt||
   Date.parse(handoff.submittedAt)<Date.parse(handoff.receipt.createdAt)||Date.parse(handoff.submittedAt)>now().getTime()||
   Date.parse(handoff.submittedAt)>=Date.parse(approved.expiresAt))throw new Error('Handoff evidence mismatch');
  const recovery=()=>parseRecoveryEvidence(guard.recoveryEvidence,guard.plan,now(),maxRecoveryAgeHours);
  const evidence=recovery();
  for(const artifact of evidence.manifest.artifacts)verifyRecoveryArtifact(artifact,await guard.verifyArtifact(artifact));
  // Enforce the guard immediately before any write as well as on entry.
  // The existing executor handles idempotency and uncertain-response reconciliation.
  const report=await executeReviewedReceipt({
   receipt:handoff.receipt,envelope:handoff.envelope,authorities:guard.authorities,customer:input.customer,
   target:input.target,mode:input.mode,approvedFingerprint:input.approvedFingerprint
  },{
   preview:manifest=>guard.executor.preview(manifest),
   status:(receipt,expected)=>guard.executor.status(receipt,expected),
   beforeApply:async approval=>{
    recovery();
    await guard.assertDrained();
    recovery();
    if(now().getTime()>=Date.parse(approval.expiresAt))throw new Error('Approval expired during protected preflight');
   },
   apply:approval=>guard.executor.apply(approval)
  },now);
  return {...report,recoveryManifestDigest:evidence.manifestDigest,activeRelease:guard.activeRelease};
 });
}
