import { readInspectionCompanies,readInspectionCompletions } from './vendor-inspection-projection';
import { verifyInspectionRole } from './vendor-inspection-role';
import type { InspectionEndpoint } from './vendor-inspection-target';
import type { PrismaClient } from '@prisma/client';
import type { VendorCustomer } from './vendor-customer-registry';
import type { RequestReceipt } from './vendor-request-ledger';
export type RequestStatus='not-confirmed'|'completed'|'review-required'|'unavailable';
export type ExpectedRequestCompletion={digest:string;approvalFingerprint:string;operators:string[];authorizationType?:'owner_mfa'|'sandbox_payment_confirmed';policyRevision?:string;brokerId?:string;reviewFingerprint?:string;policyFingerprint?:string;paymentFingerprint?:string;checkoutQuoteDigest?:string};
type Completion={entityId:string|null;userId:string;newValues:string|null;createdAt:Date};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function classifyRequestCompletion(receipt:RequestReceipt,rows:Completion[],expected?:ExpectedRequestCompletion):RequestStatus{
 const matches=rows.filter(r=>r.entityId===receipt.id);if(!matches.length)return 'not-confirmed';if(matches.length!==1)return 'review-required';
 const row=matches[0];try{
  const event:unknown=JSON.parse(row.newValues??'null');if(!object(event)||!object(event.approval))return 'review-required';
  const a=event.approval;const requested=receipt.draft.manifest.changes.map(c=>c.code).sort();
  const owner=a.authorizationType==='owner_mfa',sandbox=a.authorizationType==='sandbox_payment_confirmed';
  if(owner?(!hash(a.policyRevision)||!hash(a.reviewFingerprint)||typeof a.brokerId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(a.brokerId)):sandbox?receipt.draft.environment!=='staging'||receipt.draft.manifest.database!=='repairs_standalone_uat'||!hash(a.policyFingerprint)||!hash(a.paymentFingerprint)||!hash(a.checkoutQuoteDigest):a.authorizationType!==undefined)return 'review-required';
  const count=owner?1:2;
  if(row.userId!==receipt.draft.manifest.actorId||row.createdAt.getTime()<Date.parse(receipt.createdAt)||event.reference!==receipt.draft.manifest.reference||!hash(event.digest)||a.requestId!==receipt.id||!hash(a.approvalFingerprint)||!Array.isArray(a.operators)||a.operators.length!==count||!a.operators.every(x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x))||new Set(a.operators).size!==count||!a.operators.includes(receipt.draft.requestedBy)||!Array.isArray(event.modules)||JSON.stringify([...event.modules].sort())!==JSON.stringify(requested))return 'review-required';
  if(expected&&(a.authorizationType!==expected.authorizationType||owner&&(a.policyRevision!==expected.policyRevision||a.brokerId!==expected.brokerId||a.reviewFingerprint!==expected.reviewFingerprint)||sandbox&&(a.policyFingerprint!==expected.policyFingerprint||a.paymentFingerprint!==expected.paymentFingerprint||a.checkoutQuoteDigest!==expected.checkoutQuoteDigest)||event.digest!==expected.digest||a.approvalFingerprint!==expected.approvalFingerprint||JSON.stringify([...a.operators].sort())!==JSON.stringify([...expected.operators].sort())))return 'review-required';
  return 'completed';
 }catch{return 'review-required';}
}
/** Only call with receipts already filtered by operator scope. No arbitrary audit browsing. */
export async function inspectRequestStatuses(db:PrismaClient,customer:VendorCustomer,receipts:RequestReceipt[],endpoint?:InspectionEndpoint,expected?:ReadonlyMap<string,ExpectedRequestCompletion>){
 if(receipts.length>100||receipts.some(r=>r.draft.customerId!==customer.id||r.draft.environment!==customer.environment||r.draft.manifest.companyId!==customer.companyId||r.draft.manifest.database!==customer.database))throw new Error('Invalid request status scope');
 if(!receipts.length)return new Map<string,RequestStatus>();
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await tx.$executeRaw`SET LOCAL statement_timeout = '10000ms'`;
    if(endpoint)await verifyInspectionRole(tx,endpoint);
  const names=await tx.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
  if(names[0]?.name!==customer.database)throw new Error('Database identity mismatch');
  const companies=endpoint?await readInspectionCompanies(tx):await tx.companyProfile.findMany({select:{id:true},take:2});if(companies.length!==1||companies[0].id!==customer.companyId)throw new Error('Company identity mismatch');
  const rows=endpoint?await readInspectionCompletions(tx,receipts.map(r=>r.id)):await tx.auditLog.findMany({where:{entityType:'vendor_license_request_completion',entityId:{in:receipts.map(r=>r.id)}},select:{entityId:true,userId:true,newValues:true,createdAt:true},take:201});
  if(rows.length===201)throw new Error('Unexpected completion record volume');
  return new Map(receipts.map(r=>[r.id,classifyRequestCompletion(r,rows,expected?.get(r.id))]));
 },{isolationLevel:'RepeatableRead',timeout:15000});
}
