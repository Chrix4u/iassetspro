import { db } from './db';
import type { Prisma, PrismaClient } from '@prisma/client';
import { buildRenewalRequestItems, type ModuleRenewalIntent, type ModuleRenewalItem } from './module-renewal-request';

export class RenewalConflict extends Error {}
type RecordRow = {id:string; companyId:string; requestedBy:string; months:number; moduleIds:string[]; items:ModuleRenewalItem[]; status:'pending'|'checkout_pending'|'completed'|'rejected'|'cancelled'; createdAt:Date};
export type ModuleRenewalSummary = Pick<RecordRow,'id'|'months'|'items'|'status'> & {createdAt:string};
const summary = (row:RecordRow):ModuleRenewalSummary => ({id:row.id,months:row.months,items:row.items,status:row.status,createdAt:row.createdAt.toISOString()});
async function companyIdentity(tx:Prisma.TransactionClient){
  const rows=await tx.companyProfile.findMany({select:{id:true},take:2});
  if(rows.length!==1)throw new RenewalConflict('Company identity requires review before renewal');
  return rows[0].id;
}

export async function listModuleRenewals(database:PrismaClient=db){
  return database.$transaction(async tx=>{
    const companyId=await companyIdentity(tx);
    const records=await tx.$queryRaw<RecordRow[]>`SELECT id::text, "companyId", "requestedBy", months, "moduleIds", items, status, "createdAt" FROM public.module_renewal_requests WHERE "companyId"=${companyId} ORDER BY (status IN ('pending','checkout_pending')) DESC,"createdAt" DESC,id DESC LIMIT 100`;
    return records.map(summary);
  },{isolationLevel:'RepeatableRead'});
}

/** Request recording only. Serializes overlapping requests, never writes entitlements. */
export async function submitModuleRenewal(userId:string,intent:ModuleRenewalIntent,database:PrismaClient=db){
  return database.$transaction(async tx=>{
    const companyId=await companyIdentity(tx);
    const actor=await tx.user.findUnique({where:{id:userId},select:{status:true,isVendorAdmin:true}});
    if(!actor||actor.status!=='active'||actor.isVendorAdmin)throw new RenewalConflict('Customer account is unavailable');
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'module-renewal-company:'+companyId}))`;
    const existing=await tx.$queryRaw<RecordRow[]>`SELECT id::text, "companyId", "requestedBy", months, "moduleIds", items, status, "createdAt" FROM public.module_renewal_requests WHERE id=${intent.requestId}::uuid`;
    if(existing.length){
      const row=existing[0];
      if(row.companyId!==companyId||row.requestedBy!==userId||row.months!==intent.months||JSON.stringify(row.moduleIds)!==JSON.stringify(intent.moduleIds))throw new RenewalConflict('Request ID already used');
      return summary(row);
    }
    // Acquire the same module locks as the owner mutation path, in deterministic order.
    for(const id of intent.moduleIds)await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'module-entitlement:'+id}))`;
    const modules=await tx.systemModule.findMany({where:{id:{in:intent.moduleIds}},include:{companyModules:true}});
    let items:ModuleRenewalItem[];
    try{items=buildRenewalRequestItems(intent.moduleIds,modules);}catch{throw new RenewalConflict('One or more selected modules are no longer eligible. Refresh and try again.');}
    const overlaps=await tx.$queryRaw<{id:string}[]>`SELECT id::text FROM public.module_renewal_requests WHERE "companyId"=${companyId} AND status IN ('pending','checkout_pending') AND "moduleIds" && ${intent.moduleIds}::text[] LIMIT 1`;
    if(overlaps.length)throw new RenewalConflict('A selected module already has a pending renewal request');
    const records=await tx.$queryRaw<RecordRow[]>`INSERT INTO public.module_renewal_requests(id,"companyId","requestedBy",months,"moduleIds",items) VALUES(${intent.requestId}::uuid,${companyId},${userId},${intent.months},${intent.moduleIds}::text[],${JSON.stringify(items)}::jsonb) RETURNING id::text,"companyId","requestedBy",months,"moduleIds",items,status,"createdAt"`;
    if(records.length!==1)throw new Error('Request recording not confirmed');
    await tx.auditLog.create({data:{userId,entityType:'module_renewal_request',entityId:intent.requestId,action:'create',newValues:JSON.stringify({months:intent.months,items})}});
    return summary(records[0]);
  },{isolationLevel:'ReadCommitted',timeout:15000});
}

/** Withdraw an unfulfilled manual request. The common advisory lock prevents
 * cancellation crossing a signed worker's transaction. Future paid/checkout
 * states are deliberately not cancellable through this customer action. */
export async function cancelModuleRenewal(userId:string,id:string,database:PrismaClient=db){
 return database.$transaction(async tx=>{
  const companyId=await companyIdentity(tx);
  const actor=await tx.user.findUnique({where:{id:userId},select:{status:true,isVendorAdmin:true}});
  if(!actor||actor.status!=='active'||actor.isVendorAdmin)throw new RenewalConflict('Customer account unavailable');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'module-renewal-company:'+companyId}))`;
  const existing=await tx.$queryRaw<RecordRow[]>`SELECT id::text,"companyId","requestedBy",months,"moduleIds",items,status,"createdAt" FROM public.module_renewal_requests WHERE id=${id}::uuid AND "companyId"=${companyId}`;
  if(existing.length!==1)throw new RenewalConflict('Renewal request not found');
  if(existing[0].status==='cancelled')return summary(existing[0]);
  if(existing[0].status!=='pending')throw new RenewalConflict('Only pending manual requests can be cancelled');
  const rows=await tx.$queryRaw<RecordRow[]>`UPDATE public.module_renewal_requests SET status='cancelled' WHERE id=${id}::uuid AND "companyId"=${companyId} AND status='pending' RETURNING id::text,"companyId","requestedBy",months,"moduleIds",items,status,"createdAt"`;
  if(rows.length!==1)throw new RenewalConflict('Request state changed; refresh');
  await tx.auditLog.create({data:{userId,entityType:'module_renewal_request',entityId:id,action:'update',oldValues:JSON.stringify({status:'pending'}),newValues:JSON.stringify({status:'cancelled'})}});
  return summary(rows[0]);
 },{isolationLevel:'ReadCommitted',timeout:15000});
}
