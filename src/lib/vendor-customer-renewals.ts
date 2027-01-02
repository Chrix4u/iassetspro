import type { PrismaClient } from '@prisma/client';
import { verifyInspectionRole } from './vendor-inspection-role';
import { readInspectionCompanies } from './vendor-inspection-projection';
import type { InspectionEndpoint } from './vendor-inspection-target';
import type { VendorCustomer } from './vendor-customer-registry';
import { parseModuleRenewalRequest, type ModuleRenewalItem } from './module-renewal-request';
import { REPAIRS_PILOT_MODULES } from './installation-profile';
import { isControlPlaneCoreModule } from './module-access';

export type VendorRenewalRequest={id:string;months:number;items:ModuleRenewalItem[];status:'pending'|'checkout_pending'|'completed'|'rejected'|'cancelled';createdAt:string};
function canonicalDate(v:unknown):v is string{return typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
export function parseVendorRenewalRecord(row:Record<string,unknown>,customer:Pick<VendorCustomer,'companyId'|'profile'>):VendorRenewalRequest{
 const intent=parseModuleRenewalRequest({requestId:row.id,moduleIds:row.moduleIds,months:row.months});
 if(row.companyId!==customer.companyId||row.status!=='pending'&&row.status!=='checkout_pending'&&row.status!=='completed'&&row.status!=='rejected'&&row.status!=='cancelled'||!(row.createdAt instanceof Date)||!Number.isFinite(row.createdAt.getTime())||!Array.isArray(row.items)||row.items.length!==intent.moduleIds.length)throw Error('Invalid renewal request observation');
 const items:ModuleRenewalItem[]=row.items.map((x,i)=>{
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).sort().join(',')!=='code,moduleId,validFrom,validUntil'||x.moduleId!==intent.moduleIds[i]||typeof x.code!=='string'||! /^[a-z][a-z0-9_]{0,63}$/.test(x.code)||isControlPlaneCoreModule(x.code)||customer.profile==='repairs-pilot'&&!REPAIRS_PILOT_MODULES.has(x.code)||!canonicalDate(x.validFrom)||!canonicalDate(x.validUntil)||x.validFrom>=x.validUntil)throw Error('Invalid renewal request item');
  return {moduleId:x.moduleId,code:x.code,validFrom:x.validFrom,validUntil:x.validUntil};
 });
 if(new Set(items.map(x=>x.code)).size!==items.length)throw Error('Duplicate renewal module');
 return {id:intent.requestId,months:intent.months,items,status:row.status,createdAt:row.createdAt.toISOString()};
}

/** New view is optional until a reviewed grant on an upgraded customer DB. No write capability. */
export async function inspectCustomerRenewals(db:PrismaClient,customer:VendorCustomer,endpoint:InspectionEndpoint):Promise<VendorRenewalRequest[]|null>{
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await tx.$executeRaw`SET LOCAL statement_timeout = '5000ms'`;
  await verifyInspectionRole(tx,endpoint);
  const names=await tx.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
  if(names[0]?.name!==customer.database||endpoint.customerId!==customer.id)throw Error('Database identity mismatch');
  const companies=await readInspectionCompanies(tx);
  if(companies.length!==1||companies[0].id!==customer.companyId)throw Error('Company identity mismatch');
  const access=await tx.$queryRaw<{available:boolean|null}[]>`SELECT has_table_privilege(current_user,to_regclass('public.vendor_inspection_module_renewals'),'SELECT') AS available`;
  if(access[0]?.available!==true)return null;
  const rows=await tx.$queryRaw<Record<string,unknown>[]>`SELECT id::text,"companyId",months,"moduleIds",items,status,"createdAt" FROM public.vendor_inspection_module_renewals WHERE "companyId"=${customer.companyId} ORDER BY (status IN ('pending','checkout_pending')) DESC,"createdAt" DESC,id DESC LIMIT 100`;
  return rows.map(row=>parseVendorRenewalRecord(row,customer));
 },{isolationLevel:'RepeatableRead',timeout:12000});
}

/** Exact pending count (not truncated to the inbox's 100-row display). */
export async function inspectRenewalNotificationCount(db:PrismaClient,customer:VendorCustomer,endpoint:InspectionEndpoint):Promise<number|null>{
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await tx.$executeRaw`SET LOCAL statement_timeout = '5000ms'`;
  await verifyInspectionRole(tx,endpoint);
  const names=await tx.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
  if(names[0]?.name!==customer.database||endpoint.customerId!==customer.id)throw Error('Database identity mismatch');
  const companies=await readInspectionCompanies(tx);
  if(companies.length!==1||companies[0].id!==customer.companyId)throw Error('Company identity mismatch');
  const access=await tx.$queryRaw<{available:boolean|null}[]>`SELECT has_table_privilege(current_user,to_regclass('public.vendor_inspection_module_renewals'),'SELECT') AS available`;
  if(access[0]?.available!==true)return null;
  const rows=await tx.$queryRaw<{pending:number}[]>`SELECT count(*)::int AS pending FROM public.vendor_inspection_module_renewals WHERE "companyId"=${customer.companyId} AND status IN ('pending','checkout_pending')`;
  if(rows.length!==1||!Number.isSafeInteger(rows[0].pending)||rows[0].pending<0)throw Error('Renewal count unavailable');
  return rows[0].pending;
 },{isolationLevel:'RepeatableRead',timeout:12000});
}
