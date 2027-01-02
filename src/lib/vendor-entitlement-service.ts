import type { PrismaClient } from "@prisma/client";
import { buildVendorPlan, type VendorManifest } from "./vendor-entitlement-plan";
import { parseRenewalReference,validateCustomerRenewalManifest } from './vendor-module-renewal-draft';
import type {CheckoutReservation} from './vendor-renewal-payment';
import { parseVendorRenewalRecord } from './vendor-customer-renewals';
import { installationProfile, installationAllowsModule } from "./installation-profile";

/** Called only from the vendor-owned operator process or an isolated fixture. */
export async function executeVendorOperation(db: PrismaClient, manifest: VendorManifest, mode: "--preview" | "--apply", digest?: string, approval?: {operators:string[];approvalFingerprint:string;expiresAt:string;requestId?:string;authorizationType?:'owner_mfa'|'sandbox_payment_confirmed';policyRevision?:string;brokerId?:string;reviewFingerprint?:string;policyFingerprint?:string;paymentFingerprint?:string;checkoutQuoteDigest?:string}, sandboxReservation?:CheckoutReservation) {
  if(sandboxReservation||approval?.authorizationType==='sandbox_payment_confirmed'){
    const ref=parseRenewalReference(manifest.reference);
    if(process.env.CI!=='true'||process.env.IASSETSPRO_AUTO_RENEWAL_SANDBOX!=='true'||manifest.database!=='repairs_standalone_uat'||!ref||!sandboxReservation||sandboxReservation.status!=='checkout_pending'||sandboxReservation.requestId!==ref.id||sandboxReservation.reference!=='renewal-'+ref.id||! /^[a-f0-9]{64}$/.test(sandboxReservation.quoteDigest)||mode==='--apply'&&approval?.authorizationType!=='sandbox_payment_confirmed')throw Error('Restricted sandbox checkout reservation authority required');
  }
  if(approval?.authorizationType==='sandbox_payment_confirmed'){
    if(process.env.CI!=='true'||process.env.IASSETSPRO_AUTO_RENEWAL_SANDBOX!=='true'||manifest.database!=='repairs_standalone_uat'||!parseRenewalReference(manifest.reference)||
       !approval.requestId||!approval.policyFingerprint||!approval.paymentFingerprint||approval.checkoutQuoteDigest!==sandboxReservation?.quoteDigest||
       !/^[a-f0-9]{64}$/.test(approval.policyFingerprint)||!/^[a-f0-9]{64}$/.test(approval.paymentFingerprint)||! /^[a-f0-9]{64}$/.test(approval.approvalFingerprint)||approval.operators.length!==2||new Set(approval.operators).size!==2)throw Error('Restricted sandbox payment authority required');
  }
  if (installationProfile()!=="full" || manifest.changes.some(c=>!installationAllowsModule(c.code))) throw new Error("Fixed installation profile cannot be expanded through this tool");
  return db.$transaction(async tx=>{
      if(mode==='--preview') await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const names=await tx.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
      if(names[0]?.name!==manifest.database) throw new Error('Database identity mismatch');
      const companies=await tx.companyProfile.findMany({select:{id:true,companyName:true},take:2});
      if(companies.length!==1 || companies[0].id!==manifest.companyId) throw new Error('Company identity is missing, ambiguous or mismatched');
      const actor=await tx.user.findUnique({where:{id:manifest.actorId},select:{status:true,isVendorAdmin:true}});
      if(!actor?.isVendorAdmin || actor.status!=='active') throw new Error('Active vendor administrator audit identity required');
      const renewalRef=parseRenewalReference(manifest.reference);
      let renewal:ReturnType<typeof parseVendorRenewalRecord>|undefined;
      // The same company lock precedes module locks for all paths, including
      // a generic direct grant/revoke that is not linked to a renewal receipt.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'module-renewal-company:'+manifest.companyId}))`;
      if(renewalRef){
        if(mode==='--apply'&&(!approval?.requestId||!approval.approvalFingerprint||!approval.operators.length))throw Error('Signed renewal approval required');
        const requests=await tx.$queryRaw<Record<string,unknown>[]>`SELECT id::text,"companyId",months,"moduleIds",items,status,"createdAt" FROM public.vendor_inspection_module_renewals WHERE id=${renewalRef.id}::uuid AND "companyId"=${manifest.companyId}`;
        if(requests.length!==1)throw Error('Exact renewal request unavailable');
        renewal=parseVendorRenewalRecord(requests[0],{companyId:manifest.companyId,profile:installationProfile()});
      }
      const candidates=await tx.systemModule.findMany({where:{code:{in:manifest.changes.map(c=>c.code)}},select:{id:true},orderBy:{id:'asc'}});
      const capability=await tx.$queryRaw<{checkoutGuard:boolean}[]>`SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.module_renewal_requests') AND attname='checkoutReference' AND NOT attisdropped) AS "checkoutGuard"`;
      if(capability.length!==1||typeof capability[0].checkoutGuard!=='boolean')throw Error('Checkout reservation schema observation unavailable');
      if(capability[0].checkoutGuard){
        // New schema must expose the scoped inspector view; absence of access
        // is a failure, not evidence that no reservation exists.
        const reserved=await tx.$queryRaw<{id:string}[]>`SELECT id::text FROM public.vendor_inspection_module_renewals WHERE "companyId"=${manifest.companyId} AND status='checkout_pending' AND "moduleIds" && ${candidates.map(r=>r.id)}::text[]`;
        if(reserved.length&&(!sandboxReservation||reserved.length!==1||reserved[0].id!==sandboxReservation.requestId))throw Error('Pending checkout reservation blocks overlapping entitlement changes');
        if(sandboxReservation){
          if(!renewal||renewal.status!=='checkout_pending'||reserved.length!==1||reserved[0].id!==renewal.id)throw Error('Persisted checkout reservation missing');
          // Only the isolated sandbox authority reads private reservation columns.
          const proof=await tx.$queryRaw<{reference:string|null;digest:string|null;reservedAt:Date|null}[]>`SELECT "checkoutReference" AS reference,"checkoutQuoteDigest" AS digest,"checkoutReservedAt" AS "reservedAt" FROM public.module_renewal_requests WHERE id=${renewal.id}::uuid AND "companyId"=${manifest.companyId} AND status='checkout_pending'`;
          if(proof.length!==1||proof[0].reference!==sandboxReservation.reference||proof[0].digest!==sandboxReservation.quoteDigest||!(proof[0].reservedAt instanceof Date))throw Error('Persisted checkout reservation differs');
        }
      }else if(sandboxReservation)throw Error('Checkout reservation schema unavailable');
      for(const row of candidates) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`module-entitlement:${row.id}`}))`;
      const rows=await tx.systemModule.findMany({where:{code:{in:manifest.changes.map(c=>c.code)}},select:{id:true,code:true,isSystemLicensed:true,validFrom:true,validUntil:true,updatedAt:true,companyModules:{select:{id:true,companyId:true,isActive:true,isEnabled:true,licensedAt:true,updatedAt:true},orderBy:{id:'asc'}}}});
      if(renewal)validateCustomerRenewalManifest(manifest,sandboxReservation?{...renewal,status:'pending'}:renewal,rows,new Date());
      const plan=buildVendorPlan(manifest,rows,new Date());
      if(mode==='--preview') return {mode,company:companies[0],...plan};
      if(digest!==plan.digest) throw new Error('Plan changed; preview and review again');
      if(approval && (!Number.isFinite(Date.parse(approval.expiresAt)) || Date.parse(approval.expiresAt)<=Date.now())) throw new Error('Approval expired before commit');
      if(approval?.requestId){
        if(!/^[a-f0-9]{64}$/.test(approval.requestId))throw new Error('Invalid request identity');
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vendor-license-request:${approval.requestId}`}))`;
        if(await tx.auditLog.findFirst({where:{entityType:'vendor_license_request_completion',entityId:approval.requestId},select:{id:true}}))throw new Error('Request already completed');
      }
      for(const entry of plan.entries){
        await tx.systemModule.update({where:{id:entry.id},data:{isSystemLicensed:entry.next.isSystemLicensed,validFrom:entry.next.validFrom?new Date(entry.next.validFrom):null,validUntil:entry.next.validUntil?new Date(entry.next.validUntil):null}});
        if(entry.companyLicense!=='preserve'){
          const grant=entry.companyLicense==='grant';
          const data={isActive:grant,isEnabled:false,licensedAt:grant?new Date():null,licensedBy:grant?manifest.actorId:null,activatedAt:null,activatedBy:null};
          const company=entry.before.companyModules[0];
          if(company)await tx.companyModule.update({where:{id:company.id},data});
          else if(grant)await tx.companyModule.create({data:{systemModuleId:entry.id,companyId:'__default__',...data}});
        }
        await tx.auditLog.create({data:{userId:manifest.actorId,entityType:'vendor_entitlement',entityId:entry.id,action:'update',oldValues:JSON.stringify(entry.before),newValues:JSON.stringify({code:entry.code,...entry.next,resetCompany:entry.resetCompany,companyLicense:entry.companyLicense,reference:manifest.reference,digest:plan.digest,...(approval?{approval}: {})})}});
      }
      if(approval?.authorizationType==='owner_mfa'&&(!approval.requestId||approval.operators.length!==1||!approval.policyRevision||!approval.brokerId||!approval.reviewFingerprint||Date.parse(approval.expiresAt)<=Date.now()))throw new Error('Owner authorization expired or incomplete before commit');
      if(approval?.requestId)await tx.auditLog.create({data:{userId:manifest.actorId,entityType:'vendor_license_request_completion',entityId:approval.requestId,action:'create',newValues:JSON.stringify({reference:manifest.reference,digest:plan.digest,approval,modules:plan.entries.map(e=>e.code)})}});
      if(renewal){
        const changed=sandboxReservation?await tx.$executeRaw`UPDATE public.module_renewal_requests SET status='completed' WHERE id=${renewal.id}::uuid AND "companyId"=${manifest.companyId} AND status='checkout_pending' AND "checkoutReference"=${sandboxReservation.reference} AND "checkoutQuoteDigest"=${sandboxReservation.quoteDigest}`:await tx.$executeRaw`UPDATE public.module_renewal_requests SET status='completed' WHERE id=${renewal.id}::uuid AND "companyId"=${manifest.companyId} AND status='pending'`;
        if(changed!==1)throw Error('Exact renewal completion could not be recorded');
      }
      return {mode,company:companies[0],digest:plan.digest,updated:plan.entries.map(e=>e.code)};
  },{isolationLevel:'Serializable',timeout:30000});
}
