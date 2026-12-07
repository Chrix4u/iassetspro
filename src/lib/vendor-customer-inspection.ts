import { readInspectionCompanies,readInspectionModules } from './vendor-inspection-projection';
import { verifyInspectionRole } from './vendor-inspection-role';
import type { InspectionEndpoint } from './vendor-inspection-target';
import type { PrismaClient } from '@prisma/client';
import { summarizeVendorModules, type VendorCustomer } from './vendor-customer-registry';

/** Read-only installation inventory. Never use a caller-supplied database connection in a web route. */
export async function inspectVendorCustomer(db: PrismaClient, customer: VendorCustomer, endpoint?:InspectionEndpoint) {
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    await tx.$executeRaw`SET LOCAL statement_timeout = '10000ms'`;
    if(endpoint)await verifyInspectionRole(tx,endpoint);
    const names=await tx.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
    if(names[0]?.name!==customer.database) throw new Error('Database identity mismatch');
    const companies=endpoint?await readInspectionCompanies(tx):await tx.companyProfile.findMany({select:{id:true,companyName:true},take:2});
    if(companies.length!==1 || companies[0].id!==customer.companyId) throw new Error('Company identity mismatch');
    const rows=endpoint?await readInspectionModules(tx):await tx.systemModule.findMany({select:{code:true,isCore:true,isSystemLicensed:true,validFrom:true,validUntil:true,companyModules:{select:{companyId:true,isActive:true,isEnabled:true,licensedAt:true}}}});
    const now=new Date();
    return {customer,companyName:companies[0].companyName,observedAt:now.toISOString(),modules:summarizeVendorModules(customer,rows,now)};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
