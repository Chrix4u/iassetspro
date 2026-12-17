import type {ownerExecutionDependencies} from './vendor-owner-execution';
import type {VendorCustomer} from './vendor-customer-registry';
import type {InspectionEndpoint} from './vendor-inspection-target';
import type {RequestReceipt} from './vendor-request-ledger';
import type {OwnerAuthorizationPolicy,VerifiedOwnerAuthorization} from './vendor-owner-authorization';
import {verifyPortalOwnerAuthorization} from './vendor-integrated-owner';

/** Routine online changes are serialized by the deploy lock, a durable
 * per-request claim and the entitlement service's serializable transaction. */
export async function dispatchPortalLicense(job:{receipt:RequestReceipt;review:unknown;envelope:unknown},deps:{
 customer:VendorCustomer;target:InspectionEndpoint;policy:()=>OwnerAuthorizationPolicy;
 receipt:()=>RequestReceipt;executor:ReturnType<typeof ownerExecutionDependencies>;
 checkBackup:()=>Promise<void>;claimed:()=>boolean;claim:(a:VerifiedOwnerAuthorization)=>void;
 now?:()=>Date;
}){
 const verify=()=>{
  const receipt=deps.receipt();
  if(JSON.stringify(receipt)!==JSON.stringify(job.receipt)||deps.customer.profile!=='full'||deps.target.customerId!==deps.customer.id||deps.target.database!==deps.customer.database)throw Error('Request or installation changed');
  return verifyPortalOwnerAuthorization(job.envelope,deps.policy(),receipt,job.review,deps.customer,deps.target,deps.now?.()??new Date());
 };
 const a=verify(),exec=deps.executor;
 const expected={authorizationType:a.authorizationType,digest:a.digest,approvalFingerprint:a.approvalFingerprint,operators:a.operators,policyRevision:a.policyRevision,brokerId:a.brokerId,reviewFingerprint:a.reviewFingerprint};
 const status=await exec.status(job.receipt);
 if(status==='completed'&&await exec.status(job.receipt,expected)==='completed')return 'already-completed';
 if(status!=='not-confirmed'||deps.claimed())throw Error('Check the customer audit before continuing');
 await deps.checkBackup();
 if((await exec.preview(a.manifest)).digest!==a.digest||verify().approvalFingerprint!==a.approvalFingerprint)throw Error('Review changed');
 deps.claim(a);
 verify();
 try{await exec.apply(a);}catch{/* A response can be lost after commit. Reconcile once and never replay. */}
 if(await exec.status(job.receipt,expected)!=='completed')throw Error('Unconfirmed outcome requires reconciliation');
 return 'completed';
}
