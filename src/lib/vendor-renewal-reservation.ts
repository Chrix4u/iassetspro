/** Isolated checkout reservation rehearsal. No production role, public route,
 * provider call or entitlement mutation is enrolled here. */
import type {PrismaClient} from '@prisma/client';
import {createHash} from 'node:crypto';
import {parseVendorRenewalRecord} from './vendor-customer-renewals';
import {renewalPaymentQuoteSigningBytes,verifyRenewalPaymentQuote} from './vendor-renewal-payment';
import {verifyAutoRenewalPolicy} from './vendor-auto-renewal-policy';
import {buildRenewalRequestItems} from './module-renewal-request';

type Verify=Parameters<typeof verifyRenewalPaymentQuote>;
type Input={envelope:Verify[0];policy:Verify[1];customer:Verify[2];request:Verify[3];journal:Verify[4];authorization:unknown;authorities:Parameters<typeof verifyAutoRenewalPolicy>[1];actorId:string;now?:Date};
export async function reserveSandboxRenewalCheckout(db:PrismaClient,input:Input){
 const now=input.now??new Date(),customer=input.customer;
 if(process.env.CI!=='true'||process.env.IASSETSPRO_AUTO_RENEWAL_SANDBOX!=='true'||customer.database!=='repairs_standalone_uat'||customer.environment!=='staging'||input.policy.environment!=='test')throw Error('Restricted checkout reservation sandbox required');
 const initial=verifyRenewalPaymentQuote(input.envelope,input.policy,customer,input.request,input.journal,now);
 verifyAutoRenewalPolicy(input.authorization,input.authorities,{customerId:customer.id,companyId:customer.companyId,actorId:input.actorId,environment:initial.environment,provider:initial.provider,currency:initial.currency,amountMinor:initial.amountMinor,modules:input.request.items.map(i=>i.code),months:initial.months,policyRevision:initial.policyRevision},now);
 const digest=createHash('sha256').update(renewalPaymentQuoteSigningBytes(initial)).digest('hex');
 return db.$transaction(async tx=>{
  const names=await tx.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
  if(names[0]?.name!==customer.database)throw Error('Sandbox database mismatch');
  const company=await tx.companyProfile.findMany({select:{id:true},take:2});
  if(company.length!==1||company[0].id!==customer.companyId)throw Error('Company identity mismatch');
  const actor=await tx.user.findUnique({where:{id:input.actorId},select:{status:true,isVendorAdmin:true}});
  if(!actor?.isVendorAdmin||actor.status!=='active')throw Error('Vendor audit identity required');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'module-renewal-company:'+customer.companyId}))`;
  const rows=await tx.$queryRaw<Record<string,unknown>[]>`SELECT id::text,"companyId",months,"moduleIds",items,status,"createdAt","checkoutReference","checkoutQuoteDigest","checkoutReservedAt" FROM public.module_renewal_requests WHERE id=${initial.requestId}::uuid AND "companyId"=${customer.companyId}`;
  if(rows.length!==1)throw Error('Exact renewal request unavailable');
  const r=parseVendorRenewalRecord(rows[0],customer);
  if(r.status!=='pending'&&r.status!=='checkout_pending')throw Error('Renewal request no longer open');
  // A stored reservation is never taken as payment evidence. Revalidation is
  // against the signed original intent, and an alternate quote is refused.
  const q=verifyRenewalPaymentQuote(input.envelope,input.policy,customer,{...r,status:'pending'},input.journal,now);
  if(q.reference!==initial.reference)throw Error('Exact quote changed');
  for(const id of r.items.map(i=>i.moduleId).sort())await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'module-entitlement:'+id}))`;
  const modules=await tx.systemModule.findMany({where:{id:{in:r.items.map(i=>i.moduleId)}},include:{companyModules:true}});
  if(JSON.stringify(buildRenewalRequestItems(r.items.map(i=>i.moduleId),modules))!==JSON.stringify(r.items))throw Error('Module changed since reviewed quote');
  if(r.status==='checkout_pending'){
   if(rows[0].checkoutReference!==q.reference||rows[0].checkoutQuoteDigest!==digest||!(rows[0].checkoutReservedAt instanceof Date))throw Error('Existing checkout reservation differs');
   return {status:'checkout_pending' as const,requestId:q.requestId,reference:q.reference,quoteDigest:digest};
  }
  const changed=await tx.$executeRaw`UPDATE public.module_renewal_requests SET status='checkout_pending',"checkoutReference"=${q.reference},"checkoutQuoteDigest"=${digest},"checkoutReservedAt"=${now} WHERE id=${q.requestId}::uuid AND "companyId"=${customer.companyId} AND status='pending'`;
  if(changed!==1)throw Error('Checkout reservation not confirmed');
  await tx.auditLog.create({data:{userId:input.actorId,entityType:'module_renewal_request',entityId:q.requestId,action:'update',oldValues:JSON.stringify({status:'pending'}),newValues:JSON.stringify({status:'checkout_pending',reference:q.reference,quoteDigest:digest,sandbox:true})}});
  return {status:'checkout_pending' as const,requestId:q.requestId,reference:q.reference,quoteDigest:digest};
 },{isolationLevel:'Serializable',timeout:15000});
}
