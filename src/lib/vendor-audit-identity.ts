import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';

export type VendorIdentityManifest={database:string;companyId:string;operatorId:string;reference:string};
export function parseVendorIdentityManifest(raw:unknown):VendorIdentityManifest{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid identity manifest');
 const r=raw as Record<string,unknown>;const fields=['database','companyId','operatorId','reference'] as const;
 if(Object.keys(r).length!==fields.length||fields.some(k=>typeof r[k]!=='string'||!(/^[a-zA-Z0-9_-]{1,63}$/).test(r[k] as string)))throw new Error('Invalid identity manifest');
 return {database:r.database as string,companyId:r.companyId as string,operatorId:r.operatorId as string,reference:r.reference as string};
}
/** The authenticated host operator is the authority; this creates a non-login audit attribution record only. */
export async function provisionVendorAuditIdentity(db:PrismaClient,manifest:VendorIdentityManifest,mode:'--preview'|'--apply',approved?:string){
 return db.$transaction(async tx=>{
  const names=await tx.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
  if(names[0]?.name!==manifest.database)throw new Error('Database identity mismatch');
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('vendor-audit-identity'))`;
  const companies=await tx.companyProfile.findMany({select:{id:true,isSetupComplete:true},take:2});
  if(companies.length!==1||companies[0].id!==manifest.companyId||!companies[0].isSetupComplete)throw new Error('Commissioned company identity required');
  if(!await tx.user.count({where:{status:'active',isVendorAdmin:false,userRoles:{some:{role:{slug:'admin'}}}}}))throw new Error('First customer administrator required');
  const username='vendor-audit-'+manifest.operatorId.toLowerCase();const email=username+'@vendor.invalid';
  const existing=await tx.user.findFirst({where:{OR:[{username},{email}]},select:{id:true}});
  if(existing)throw new Error('Identity already exists; no existing account may be converted');
  const digest=createHash('sha256').update(JSON.stringify({manifest,username,email,company:companies[0]})).digest('hex');
  if(mode==='--preview')return {mode,username,digest};
  if(mode!=='--apply'||approved!==digest)throw new Error('Review digest mismatch');
  const identity=await tx.user.create({data:{username,email,fullName:'Vendor audit: '+manifest.operatorId,passwordHash:'NON_INTERACTIVE_VENDOR_AUDIT_IDENTITY',status:'active',isVendorAdmin:true},select:{id:true,username:true}});
  await tx.auditLog.create({data:{userId:identity.id,action:'create',entityType:'vendor_audit_identity',entityId:identity.id,newValues:JSON.stringify({operatorId:manifest.operatorId,reference:manifest.reference,digest})}});
  return {mode,username,digest,actorId:identity.id};
 },{isolationLevel:'Serializable',timeout:15000});
}
