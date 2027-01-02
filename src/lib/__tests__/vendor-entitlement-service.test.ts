import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { parseVendorManifest } from '../vendor-entitlement-plan';
import { executeVendorOperation } from '../vendor-entitlement-service';
const now=new Date('2026-12-06T12:00:00.000Z');
const row={id:'module-1',code:'assets',isSystemLicensed:true,validFrom:null,validUntil:null,updatedAt:now,companyModules:[{id:'local-1',companyId:'__default__',isActive:true,isEnabled:true,licensedAt:now,updatedAt:now}]};
const manifest=parseVendorManifest({database:'test_company',companyId:'company-1',actorId:'vendor-1',reference:'contract-1',changes:[{code:'assets',action:'revoke'}]});
const tx={$queryRaw:vi.fn(),$executeRaw:vi.fn(),companyProfile:{findMany:vi.fn()},user:{findUnique:vi.fn()},systemModule:{findMany:vi.fn(),update:vi.fn()},companyModule:{update:vi.fn(),create:vi.fn()},auditLog:{create:vi.fn(),findFirst:vi.fn()}};
const db={$transaction:vi.fn(async (run:(t:typeof tx)=>Promise<unknown>)=>run(tx))} as unknown as PrismaClient;
describe('vendor transaction boundary (mocked persistence)',()=>{
 beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('IASSETSPRO_DEPLOYMENT_PROFILE','full');tx.$queryRaw.mockImplementation(async(q:TemplateStringsArray)=>q.join('').includes('pg_attribute')?[{checkoutGuard:false}]:[{name:'test_company'}]);tx.companyProfile.findMany.mockResolvedValue([{id:'company-1',companyName:'Fixture'}]);tx.user.findUnique.mockResolvedValue({status:'active',isVendorAdmin:true});tx.systemModule.findMany.mockResolvedValue([row]);});
 afterEach(()=>vi.unstubAllEnvs());
 it('previews with no writes',async()=>{const result=await executeVendorOperation(db,manifest,'--preview');expect(result.digest).toMatch(/^[a-f0-9]{64}$/);expect(tx.$executeRaw.mock.calls[0][0][0]).toBe('SET TRANSACTION READ ONLY');expect(tx.systemModule.update).not.toHaveBeenCalled();expect(tx.companyModule.update).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();});
 it('rejects mismatched database and company identity',async()=>{tx.$queryRaw.mockResolvedValueOnce([{name:'wrong'}]);await expect(executeVendorOperation(db,manifest,'--preview')).rejects.toThrow(/Database identity/);tx.companyProfile.findMany.mockResolvedValueOnce([{id:'other'}]);await expect(executeVendorOperation(db,manifest,'--preview')).rejects.toThrow(/Company identity/);expect(tx.systemModule.update).not.toHaveBeenCalled();});
 it('rejects non-vendor and inactive audit identity',async()=>{for(const actor of [{status:'active',isVendorAdmin:false},{status:'inactive',isVendorAdmin:true}]){tx.user.findUnique.mockResolvedValueOnce(actor);await expect(executeVendorOperation(db,manifest,'--preview')).rejects.toThrow(/administrator/);}expect(tx.systemModule.update).not.toHaveBeenCalled();});
 it('refuses stale approval and applies exact reviewed revocation with audit',async()=>{await expect(executeVendorOperation(db,manifest,'--apply','0'.repeat(64))).rejects.toThrow(/Plan changed/);expect(tx.systemModule.update).not.toHaveBeenCalled();const preview=await executeVendorOperation(db,manifest,'--preview');await executeVendorOperation(db,manifest,'--apply',preview.digest);expect(tx.systemModule.update).toHaveBeenCalledWith({where:{id:'module-1'},data:{isSystemLicensed:false,validFrom:null,validUntil:null}});expect(tx.companyModule.update).toHaveBeenCalledWith({where:{id:'local-1'},data:{isActive:false,isEnabled:false,licensedAt:null,licensedBy:null,activatedAt:null,activatedBy:null}});expect(tx.auditLog.create).toHaveBeenCalledOnce();});
 it('grants both vendor and company licenses without activating, and attributes the grant to the vendor',async()=>{const grant=parseVendorManifest({database:'test_company',companyId:'company-1',actorId:'vendor-1',reference:'grant-1',changes:[{code:'assets',action:'grant',validFrom:new Date(Date.now()-60000).toISOString(),validUntil:new Date(Date.now()+86400000).toISOString()}]});tx.systemModule.findMany.mockResolvedValue([{...row,isSystemLicensed:false,companyModules:[]}]);const preview=await executeVendorOperation(db,grant,'--preview');expect(tx.companyModule.create).not.toHaveBeenCalled();await executeVendorOperation(db,grant,'--apply',preview.digest);expect(tx.companyModule.create).toHaveBeenCalledWith({data:{systemModuleId:'module-1',companyId:'__default__',isActive:true,isEnabled:false,licensedAt:expect.any(Date),licensedBy:'vendor-1',activatedAt:null,activatedBy:null}});});
 it('rejects expired signed review evidence and records valid approval attribution transactionally',async()=>{const preview=await executeVendorOperation(db,manifest,'--preview');const approval={operators:['approver','requester'],approvalFingerprint:'b'.repeat(64),expiresAt:new Date(Date.now()-1000).toISOString()};await expect(executeVendorOperation(db,manifest,'--apply',preview.digest,approval)).rejects.toThrow(/expired/);expect(tx.systemModule.update).not.toHaveBeenCalled();approval.expiresAt=new Date(Date.now()+60000).toISOString();await executeVendorOperation(db,manifest,'--apply',preview.digest,approval);expect(JSON.parse(tx.auditLog.create.mock.calls[0][0].data.newValues).approval).toEqual(approval);});
 it('refuses a completed request even after a newly reviewed preview and records completion atomically',async()=>{const preview=await executeVendorOperation(db,manifest,'--preview');const approval={operators:['approver','requester'],approvalFingerprint:'b'.repeat(64),expiresAt:new Date(Date.now()+60000).toISOString(),requestId:'c'.repeat(64)};tx.auditLog.findFirst.mockResolvedValueOnce({id:'completed'});await expect(executeVendorOperation(db,manifest,'--apply',preview.digest,approval)).rejects.toThrow(/already completed/);expect(tx.systemModule.update).not.toHaveBeenCalled();tx.auditLog.findFirst.mockResolvedValueOnce(null);await executeVendorOperation(db,manifest,'--apply',preview.digest,approval);expect(tx.auditLog.create).toHaveBeenCalledWith({data:expect.objectContaining({entityType:'vendor_license_request_completion',entityId:approval.requestId})});});
 it('requires signed approval for customer renewal and records completion only with exact full request',async()=>{
  const anchor=new Date(),id='d2f99f10-c390-489d-a089-cb3195e5f211',from=new Date(anchor.getTime()-86400000),until=new Date(Date.UTC(anchor.getUTCFullYear()+1,0,1,12));
  const expiry=new Date(until);expiry.setUTCMonth(expiry.getUTCMonth()+1);
  const r={id,companyId:'company-1',months:1,moduleIds:['module-1'],items:[{moduleId:'module-1',code:'assets',validFrom:from.toISOString(),validUntil:until.toISOString()}],status:'pending',createdAt:new Date(anchor.getTime()-1000)};
  const grant=parseVendorManifest({...manifest,reference:'RENEWAL-'+id+'-'+anchor.getTime(),changes:[{code:'assets',action:'grant',validFrom:from.toISOString(),validUntil:expiry.toISOString()}]});
  tx.systemModule.findMany.mockResolvedValue([{...row,validFrom:from,validUntil:until}]);tx.$executeRaw.mockResolvedValue(1);
  tx.$queryRaw.mockResolvedValueOnce([{name:'test_company'}]).mockResolvedValueOnce([r]);
  const preview=await executeVendorOperation(db,grant,'--preview');expect(tx.systemModule.update).not.toHaveBeenCalled();
  await expect(executeVendorOperation(db,grant,'--apply',preview.digest)).rejects.toThrow('Signed renewal approval required');
  const approval={operators:['approver'],approvalFingerprint:'b'.repeat(64),requestId:'c'.repeat(64),expiresAt:new Date(Date.now()+60000).toISOString()};
  tx.$queryRaw.mockResolvedValueOnce([{name:'test_company'}]).mockResolvedValueOnce([r]);tx.auditLog.findFirst.mockResolvedValueOnce(null);
  await executeVendorOperation(db,grant,'--apply',preview.digest,approval);
  expect(tx.systemModule.update).toHaveBeenCalledWith({where:{id:'module-1'},data:{isSystemLicensed:true,validFrom:from,validUntil:expiry}});
  const statusWrite=tx.$executeRaw.mock.calls.find(c=>c[0][0].includes('UPDATE public.module_renewal_requests'));
  expect(statusWrite?.[1]).toBe(id);expect(tx.companyModule.update).not.toHaveBeenCalled();
  tx.systemModule.update.mockClear();tx.$queryRaw.mockResolvedValueOnce([{name:'test_company'}]).mockResolvedValueOnce([{...r,status:'completed'}]);
  await expect(executeVendorOperation(db,grant,'--apply',preview.digest,approval)).rejects.toThrow();expect(tx.systemModule.update).not.toHaveBeenCalled();
 });
 it('refuses sandbox payment authority for non-fixture databases',async()=>{
  const approval={operators:['owner','reviewer'],approvalFingerprint:'b'.repeat(64),requestId:'c'.repeat(64),expiresAt:new Date(Date.now()+60000).toISOString(),authorizationType:'sandbox_payment_confirmed' as const,policyFingerprint:'d'.repeat(64),paymentFingerprint:'e'.repeat(64)};
  await expect(executeVendorOperation(db,manifest,'--apply','0'.repeat(64),approval)).rejects.toThrow(/sandbox/i);
  expect(tx.systemModule.update).not.toHaveBeenCalled();expect(tx.$queryRaw).not.toHaveBeenCalled();
 });
 it('refuses a direct manual mutation overlapping a reserved checkout before any write',async()=>{
  tx.$queryRaw.mockResolvedValueOnce([{name:'test_company'}]).mockResolvedValueOnce([{checkoutGuard:true}]).mockResolvedValueOnce([{id:'d2f99f10-c390-489d-a089-cb3195e5f211'}]);
  await expect(executeVendorOperation(db,manifest,'--preview')).rejects.toThrow(/checkout reservation/i);
  expect(tx.systemModule.update).not.toHaveBeenCalled();
 });
 it('cannot expand a fixed pilot installation',async()=>{vi.stubEnv('IASSETSPRO_DEPLOYMENT_PROFILE','repairs-pilot');await expect(executeVendorOperation(db,manifest,'--preview')).rejects.toThrow(/Fixed installation/);expect(tx.$queryRaw).not.toHaveBeenCalled();});
});
