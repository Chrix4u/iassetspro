import type { Prisma } from '@prisma/client';
import type { SystemModuleState } from './module-access';
export type InspectionModuleRow=Omit<SystemModuleState,'companyModules'>&{hasCompanyModule:boolean;companyId:string|null;isActive:boolean|null;isEnabled:boolean|null;licensedAt:Date|null};
export function groupInspectionModules(rows:InspectionModuleRow[]):SystemModuleState[]{
 const groups=new Map<string,SystemModuleState>();
 for(const row of rows){
  let state=groups.get(row.code);
  if(!state){state={code:row.code,isCore:row.isCore,isSystemLicensed:row.isSystemLicensed,validFrom:row.validFrom,validUntil:row.validUntil,companyModules:[]};groups.set(row.code,state);}
  if(row.hasCompanyModule){if(typeof row.isActive!=='boolean'||typeof row.isEnabled!=='boolean')throw new Error('Invalid module projection');state.companyModules.push({companyId:row.companyId,isActive:row.isActive,isEnabled:row.isEnabled,licensedAt:row.licensedAt});}
 }
 return [...groups.values()];
}
export function readInspectionCompanies(tx:Prisma.TransactionClient){return tx.$queryRaw<{id:string;companyName:string}[]>`SELECT id, "companyName" FROM public.vendor_inspection_company LIMIT 2`;}
export async function readInspectionModules(tx:Prisma.TransactionClient){return groupInspectionModules(await tx.$queryRaw<InspectionModuleRow[]>`SELECT code,"isCore","isSystemLicensed","validFrom","validUntil","hasCompanyModule","companyId","isActive","isEnabled","licensedAt" FROM public.vendor_inspection_modules`);}
export function readInspectionCompletions(tx:Prisma.TransactionClient,ids:string[]){return tx.$queryRaw<{entityId:string|null;userId:string;newValues:string|null;createdAt:Date}[]>`SELECT "entityId","userId","newValues","createdAt" FROM public.vendor_inspection_completions WHERE "entityId" = ANY(${ids}::text[]) LIMIT 201`;}
