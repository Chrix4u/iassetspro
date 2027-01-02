import {dispatchPortalLicense} from '../src/lib/vendor-portal-dispatch';
import {createIntegratedOwnerAuthority,parsePortalOwnerPolicy} from '../src/lib/vendor-integrated-owner';
import {buildOwnerReviewArtifact,readOwnerReviewArtifact} from '../src/lib/vendor-owner-review';
import {ownerAuthorizationSigningBytes,parseOwnerAuthorizationPolicy,verifyOwnerLicenseAuthorization} from '../src/lib/vendor-owner-authorization';
import {ownerExecutionDependencies} from '../src/lib/vendor-owner-execution';
import {assertOwnerDatabaseFence} from '../src/lib/vendor-owner-database-fence';
import {executeReviewedReceipt,reviewedReceiptDependencies} from '../src/lib/vendor-receipt-execution';
import assert from 'node:assert/strict';
import {verifyVendorConsoleServiceFixture} from './verify-vendor-console-service-fixture';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequestLedger } from '../src/lib/vendor-request-ledger';
import { classifyRequestCompletion,inspectRequestStatuses,type ExpectedRequestCompletion } from '../src/lib/vendor-request-status';
import { generateKeyPairSync, sign,randomUUID,createHmac } from 'node:crypto';
import { prepareReviewedHandoff } from '../src/lib/vendor-reviewed-handoff';
import { approvalSigningBytes, parseApprovalAuthorities, verifyVendorLicenseApproval } from '../src/lib/vendor-license-approval';
import { spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';
import { parseVendorManifest } from '../src/lib/vendor-entitlement-plan';
import { executeVendorOperation } from '../src/lib/vendor-entitlement-service';
import { readInspectionCompanies,readInspectionModules,readInspectionCompletions } from '../src/lib/vendor-inspection-projection';
import { preflightInspectionRole,verifyInspectionRole } from '../src/lib/vendor-inspection-role';
import { inspectVendorCustomer } from '../src/lib/vendor-customer-inspection';
import { parseVendorIdentityManifest, provisionVendorAuditIdentity } from '../src/lib/vendor-audit-identity';
import {submitModuleRenewal,listModuleRenewals,cancelModuleRenewal} from '../src/lib/module-renewal-store';
import {createCustomerRenewalDraft,extendUtc} from '../src/lib/vendor-module-renewal-draft';
import type { VendorCustomer } from '../src/lib/vendor-customer-registry';

import {renewalRequestDigest,renewalPaymentQuoteSigningBytes,type CheckoutReservation} from '../src/lib/vendor-renewal-payment';
import {reserveSandboxRenewalCheckout} from '../src/lib/vendor-renewal-reservation';
import {autoRenewalPolicySigningBytes} from '../src/lib/vendor-auto-renewal-policy';
import {createRenewalCheckoutRegister,initializeRenewalCheckout} from '../src/lib/vendor-renewal-checkout';
import {executeSandboxAutoRenewal,type SandboxPaymentAuthorization} from '../src/lib/vendor-auto-renewal-job';
import type {RequestReceipt} from '../src/lib/vendor-request-ledger';
const url=process.env.DATABASE_URL;
if(process.env.CI!=='true'||process.env.REPAIRS_STANDALONE_FIXTURE!=='1'||!url) throw new Error('CI standalone fixture required');
const target=new URL(url);
if(!['127.0.0.1','localhost','[::1]'].includes(target.hostname)||target.pathname!=='/repairs_standalone_uat') throw new Error('Refusing non-fixture database');
const db=new PrismaClient({adapter:createAdapter(url)});
async function main(){
 const profiles=await db.companyProfile.findMany({take:2});
 assert.ok(profiles.length<=1);
 const profile=profiles[0]??await db.companyProfile.create({data:{companyName:'Vendor entitlement isolated fixture'}});
 // Commission the disposable fixture before provisioning a non-login vendor audit identity.
 await db.companyProfile.update({where:{id:profile.id},data:{isSetupComplete:true}});
 const adminRole=await db.role.findUniqueOrThrow({where:{slug:'admin'}});
 if(!await db.user.count({where:{status:'active',isVendorAdmin:false,userRoles:{some:{roleId:adminRole.id}}}})) await db.user.create({data:{username:'fixture-customer-admin',email:'fixture-customer-admin@example.invalid',fullName:'Fixture admin',passwordHash:'unusable-fixture',status:'active',userRoles:{create:{roleId:adminRole.id}}}});
 const identity=parseVendorIdentityManifest({database:'repairs_standalone_uat',companyId:profile.id,operatorId:'ci-operator',reference:'ci-approved-identity'});
 const reviewed=await provisionVendorAuditIdentity(db,identity,'--preview');
 await assert.rejects(provisionVendorAuditIdentity(db,identity,'--apply','0'.repeat(64)),/digest/);
 const provisioned=await provisionVendorAuditIdentity(db,identity,'--apply',reviewed.digest);
 assert.ok(provisioned.actorId);
 const actor=await db.user.findUniqueOrThrow({where:{id:provisioned.actorId},include:{userRoles:true}});
 assert.equal(actor.isVendorAdmin,true);assert.equal(actor.userRoles.length,0);
 await assert.rejects(provisionVendorAuditIdentity(db,identity,'--preview'),/already exists/);
 assert.equal(await db.auditLog.count({where:{userId:actor.id,entityType:'vendor_audit_identity'}}),1);
 const now=Date.now();
 const dates={validFrom:new Date(now-60000).toISOString(),validUntil:new Date(now+86400000).toISOString()};
 const make=(change:unknown,overrides:Record<string,unknown>={})=>parseVendorManifest({database:'repairs_standalone_uat',companyId:profile.id,actorId:actor.id,reference:'ci-vendor-contract',changes:[change],...overrides});
 const grant=make({code:'assets',action:'grant',...dates});
 await assert.rejects(executeVendorOperation(db,{...grant,companyId:'wrong-company'},'--preview'),/Company identity/);
 await assert.rejects(executeVendorOperation(db,{...grant,actorId:'wrong-actor'},'--preview'),/administrator/);
 // This is a disposable database after the standalone browser scenario.
 const asset=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 assert.equal(asset.companyModules.length,1);
 const local=asset.companyModules[0];
 assert.equal(local.companyId,'__default__');
 await db.companyModule.update({where:{id:local.id},data:{isActive:true,isEnabled:true,licensedAt:new Date(now),activatedAt:new Date(now)}});
 const renewal=await executeVendorOperation(db,grant,'--preview');
 await executeVendorOperation(db,grant,'--apply',renewal.digest);
 const renewed=await db.companyModule.findUniqueOrThrow({where:{id:local.id}});
 assert.equal(renewed.isActive,true);assert.equal(renewed.isEnabled,true);
 const rev=make({code:'assets',action:'revoke'});
 const before=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 const preview=await executeVendorOperation(db,rev,'--preview');
 assert.deepEqual(await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}}),before);
 await assert.rejects(executeVendorOperation(db,rev,'--apply','0'.repeat(64)),/Plan changed/);
 await executeVendorOperation(db,rev,'--apply',preview.digest);
 let state=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 assert.equal(state.isSystemLicensed,false);assert.ok(state.companyModules.every(c=>!c.isEnabled&&!c.isActive));
 const next=await executeVendorOperation(db,grant,'--preview');
 await executeVendorOperation(db,grant,'--apply',next.digest);
 state=await db.systemModule.findUniqueOrThrow({where:{code:'assets'},include:{companyModules:true}});
 assert.equal(state.isSystemLicensed,true);assert.ok(state.companyModules.length>0&&state.companyModules.every(c=>!c.isEnabled&&c.isActive&&c.licensedAt&&c.licensedBy===actor.id));
 assert.equal(await db.auditLog.count({where:{userId:actor.id,entityType:'vendor_entitlement'}}),3);
 const customer:VendorCustomer={id:'fixture',companyId:profile.id,database:'repairs_standalone_uat',hostname:'fixture.example.test',environment:'staging',profile:'full'};
 // Ephemeral signing identities exist only inside this isolated CI process.
 const requester=generateKeyPairSync('ed25519'),approver=generateKeyPairSync('ed25519');
 const authorities=parseApprovalAuthorities({version:1,authorities:[{id:'ci-requester',role:'requester',publicKey:requester.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{fixture:actor.id}},{id:'ci-approver',role:'approver',publicKey:approver.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{fixture:actor.id}}]});
 const signedPreview=await executeVendorOperation(db,grant,'--preview');
 const issuedAt=new Date(Date.now()-1000).toISOString(),expiresAt=new Date(Date.now()+600000).toISOString();
 const payload={version:1,customerId:customer.id,environment:customer.environment,hostname:customer.hostname,databaseHost:target.hostname,databasePort:Number(target.port||5432),manifest:{database:grant.database,companyId:grant.companyId,actorId:grant.actorId,reference:grant.reference,changes:[{code:'assets',action:'grant',...dates}]},planDigest:signedPreview.digest,issuedAt,expiresAt};
 const bytes=approvalSigningBytes(payload);
 const envelope={payload,signatures:[{operatorId:'ci-requester',signature:sign(null,bytes,requester.privateKey).toString('base64')},{operatorId:'ci-approver',signature:sign(null,bytes,approver.privateKey).toString('base64')}]};
 const connection={host:target.hostname,port:Number(target.port||5432),database:customer.database};
 assert.throws(()=>verifyVendorLicenseApproval({...envelope,payload:{...payload,planDigest:'0'.repeat(64)}},authorities,customer,connection,new Date()),/approval/i);
 const approved=verifyVendorLicenseApproval(envelope,authorities,customer,connection,new Date());
 const attribution={operators:approved.operators,approvalFingerprint:approved.approvalFingerprint,expiresAt:approved.expiresAt};
 await executeVendorOperation(db,approved.manifest,'--apply',approved.digest,attribution);
 await assert.rejects(executeVendorOperation(db,approved.manifest,'--apply',approved.digest,attribution),/Plan changed/);
 const events=await db.auditLog.findMany({where:{userId:actor.id,entityType:'vendor_entitlement'},select:{newValues:true}});
 assert.equal(events.length,4);assert.equal(events.filter(e=>JSON.parse(e.newValues??'{}').approval?.approvalFingerprint===approved.approvalFingerprint).length,1);
 console.log('Signed review accepted once; tampered approval and stale replay rejected; approval attribution persisted.');
 // Full saved-receipt lifecycle on the existing disposable CI installation.
 const ledger=createRequestLedger(mkdtempSync(join(tmpdir(),'iassetspro-ci-receipts-')),process.getuid!());
 const receipt=ledger.submit({draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'ci-requester',manifest:payload.manifest});
 const receiptPreview=await executeVendorOperation(db,grant,'--preview');
 const receiptPayload=prepareReviewedHandoff(receipt,JSON.parse(JSON.stringify(receiptPreview)),customer,{...connection,customerId:customer.id},new Date()).payload;
 const makeEnvelope=(p:typeof receiptPayload)=>{const b=approvalSigningBytes(p);return {payload:p,signatures:[{operatorId:'ci-requester',signature:sign(null,b,requester.privateKey).toString('base64')},{operatorId:'ci-approver',signature:sign(null,b,approver.privateKey).toString('base64')}]};};
 const receiptApproval=verifyVendorLicenseApproval(makeEnvelope(receiptPayload),authorities,customer,connection,new Date(),receipt);
 const receiptAttribution={operators:receiptApproval.operators,approvalFingerprint:receiptApproval.approvalFingerprint,expiresAt:receiptApproval.expiresAt,requestId:receiptApproval.requestId};
 const workerInput={receipt,envelope:makeEnvelope(receiptPayload),authorities,customer,target:connection,mode:'--apply' as const,approvedFingerprint:receiptApproval.approvalFingerprint};
 const workerDeps=reviewedReceiptDependencies(db,customer);
 assert.equal((await executeReviewedReceipt({...workerInput,mode:'--check'},workerDeps)).status,'ready-for-authorized-operator');
 assert.equal((await executeReviewedReceipt(workerInput,workerDeps)).status,'completed');
 assert.equal((await executeReviewedReceipt(workerInput,workerDeps)).status,'already-completed');
 const fresh=await executeVendorOperation(db,grant,'--preview');
 const repeat=verifyVendorLicenseApproval(makeEnvelope({...receiptPayload,planDigest:fresh.digest}),authorities,customer,connection,new Date(),receipt);
 await assert.rejects(executeVendorOperation(db,repeat.manifest,'--apply',repeat.digest,{...receiptAttribution,approvalFingerprint:repeat.approvalFingerprint}),/Request already completed/);
 assert.equal(await db.auditLog.count({where:{entityType:'vendor_license_request_completion',entityId:receipt.id}}),1);
 console.log('Saved receipt approval and duplicate-execution denial passed in isolated PostgreSQL.');
 // The independent-broker evidence and database adapter are exercised only
 // against this synthetic CI database. The fixture does not establish or
 // simulate a production fence or authenticate a real owner.
 const ownerReceipt=ledger.submit({draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'ci-owner',manifest:{...payload.manifest,reference:'ci-owner-license-contract'}});
 const ownerManifest=parseVendorManifest(ownerReceipt.draft.manifest);
 const ownerTarget={...connection,customerId:customer.id};
 const ownerPreview=await executeVendorOperation(db,ownerManifest,'--preview');
 const ownerReview=buildOwnerReviewArtifact(ownerReceipt,JSON.parse(JSON.stringify(ownerPreview)),customer,ownerTarget,new Date());
 const ownerProjection=readOwnerReviewArtifact(ownerReview,ownerReceipt,customer,ownerTarget,new Date());
 const broker=generateKeyPairSync('ed25519');
 const ownerPolicy=parseOwnerAuthorizationPolicy({version:1,brokerId:'ci-broker',publicKey:broker.publicKey.export({format:'der',type:'spki'}).toString('base64'),revision:'b'.repeat(64),ownerId:'ci-owner',credentialRevision:'c'.repeat(64),customers:{fixture:actor.id}});
 const confirmedAt=new Date().toISOString();
 const ownerPayload={version:1,kind:'owner_license_authorization',brokerId:ownerPolicy.brokerId,policyRevision:ownerPolicy.revision,ownerId:ownerPolicy.ownerId,credentialRevision:ownerPolicy.credentialRevision,requestId:ownerReceipt.id,customerId:customer.id,reviewFingerprint:ownerProjection.reviewFingerprint,planDigest:ownerProjection.planDigest,challengeId:'d'.repeat(64),sessionBinding:'e'.repeat(64),authentication:'fresh_password_and_active_totp',confirmedAt,issuedAt:confirmedAt,expiresAt:new Date(Date.parse(confirmedAt)+240000).toISOString()};
 const ownerEnvelope={payload:ownerPayload,signature:sign(null,ownerAuthorizationSigningBytes(ownerPayload),broker.privateKey).toString('base64')};
 const ownerApproval=verifyOwnerLicenseAuthorization(ownerEnvelope,ownerPolicy,ownerReceipt,ownerReview,customer,ownerTarget,new Date());
 const ownerExecutor=ownerExecutionDependencies(db,customer);
 const expectedOwner={authorizationType:ownerApproval.authorizationType,digest:ownerApproval.digest,approvalFingerprint:ownerApproval.approvalFingerprint,operators:ownerApproval.operators,policyRevision:ownerApproval.policyRevision,brokerId:ownerApproval.brokerId,reviewFingerprint:ownerApproval.reviewFingerprint};
 assert.equal(await ownerExecutor.status(ownerReceipt),'not-confirmed');
 assert.equal((await ownerExecutor.preview(ownerApproval.manifest)).digest,ownerApproval.digest);
 await ownerExecutor.apply(ownerApproval);
 assert.equal(await ownerExecutor.status(ownerReceipt,expectedOwner),'completed');
 assert.equal(await ownerExecutor.status(ownerReceipt,{...expectedOwner,authorizationType:undefined}),'review-required');
 assert.equal(await db.auditLog.count({where:{entityType:'vendor_license_request_completion',entityId:ownerReceipt.id}}),1);
 await assert.rejects(ownerExecutor.apply(ownerApproval),/Plan changed|already completed/);
 await assert.rejects(assertOwnerDatabaseFence(db,customer.database,decodeURIComponent(target.username)),/exclusive owner mutation fence/);
 console.log('Owner authorization audit and stale replay denial verified in disposable PostgreSQL; privileged fixture DB owner rejected by the independent fence checker.');



 // Use the disposable CI customer for the full Super Admin signature, dispatch,
 // database change and audit path. No production credentials or backup access.
 {
  const r=ledger.submit({draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'ci-owner',manifest:{...payload.manifest,reference:'ci-portal-license-contract'}});
  const op={id:'ci-owner',tokenHash:'1'.repeat(64),passwordManagement:true as const,passwordVerifier:{salt:'synthetic',verifier:'synthetic'},mfaGeneration:'c'.repeat(32),customers:[customer.id],requesterActors:{fixture:r.draft.manifest.actorId}};
  const portalKey=generateKeyPairSync('ed25519');
  const policy=parsePortalOwnerPolicy({version:2,brokerId:'portal-fixture',ownerId:op.id,revision:'9'.repeat(64),publicKey:portalKey.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:op.requesterActors},op);
  const endpoint={...ownerTarget,user:'fixture-reader'};
  const jobs:Parameters<typeof dispatchPortalLicense>[0][]=[];
  const issuer=createIntegratedOwnerAuthority({policy:()=>policy,key:portalKey.privateKey,mfa:{status:()=>({status:'active',recoveryRemaining:1}),verify:(_id,_g,mode,code)=>mode==='login'&&code==='123456'},target:()=>endpoint,preview:async()=>ownerExecutor.preview(parseVendorManifest(r.draft.manifest)),deliver:(receipt,review,envelope)=>jobs.push({receipt,review,envelope}),pending:()=>jobs.length>0});
  const ctx={operator:op,receipt:r,customer,sessionBinding:'8'.repeat(64)};
  const item=await issuer.begin(ctx);
  issuer.confirm(ctx,{challengeId:item.challengeId,reviewFingerprint:item.review.reviewFingerprint,factor:'123456',confirmed:true});
  assert.equal(jobs.length,1);
  let claims=0;
  const deps={customer,target:endpoint,policy:()=>policy,receipt:()=>r,executor:ownerExecutor,checkBackup:async()=>{},claimed:()=>claims>0,claim:()=>{claims++;}};
  assert.equal(await dispatchPortalLicense(jobs[0],deps),'completed');
  assert.equal(await dispatchPortalLicense(jobs[0],deps),'already-completed');
  assert.equal(claims,1);
  assert.equal(await db.auditLog.count({where:{entityType:'vendor_license_request_completion',entityId:r.id}}),1);
  console.log('Super Admin signature, protected execution, exact completion and replay check passed.');
 }
 await assert.rejects(preflightInspectionRole(db,{customerId:customer.id,host:target.hostname,port:Number(target.port||5432),database:customer.database,user:decodeURIComponent(target.username)}),/least-privilege/);
 console.log('Dedicated inspection preflight refused the privileged CI database owner.');
 const snapshot=await inspectVendorCustomer(db,customer);
 assert.equal(snapshot.companyName,profile.companyName);
 const assets=snapshot.modules.find(m=>m.code==='assets');
 assert.ok(assets?.vendorAuthorized);assert.equal(assets.licensed,true);assert.equal(assets.operational,false);
 assert.ok(snapshot.modules.find(m=>m.code==='repairs')?.operational);
 await assert.rejects(inspectVendorCustomer(db,{...customer,companyId:'wrong-company'}),/Company identity/);
 await assert.rejects(inspectVendorCustomer(db,{...customer,database:'wrong-db'}),/Database identity/);
 console.log('Customer registry read-only inspection and target rejection verified.');
 // The role and its grants exist only in this rollback-only, isolated CI transaction.
 const rollback=new Error('Fixture permission rehearsal rollback');
 await assert.rejects(db.$transaction(async tx=>{
  await tx.$executeRaw`CREATE ROLE iassetspro_ci_projection_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`;
  await tx.$executeRaw`GRANT USAGE ON SCHEMA public TO iassetspro_ci_projection_reader`;
  await tx.$executeRaw`GRANT SELECT ON public.vendor_inspection_company,public.vendor_inspection_modules,public.vendor_inspection_completions TO iassetspro_ci_projection_reader`;
  await tx.$executeRaw`SET LOCAL ROLE iassetspro_ci_projection_reader`;
  await verifyInspectionRole(tx,{customerId:customer.id,host:target.hostname,port:Number(target.port||5432),database:customer.database,user:'iassetspro_ci_projection_reader'});
  const companies=await readInspectionCompanies(tx);assert.deepEqual(companies,[{id:profile.id,companyName:profile.companyName}]);
  const modules=await readInspectionModules(tx);assert.ok(modules.some(m=>m.code==='repairs'));
  const completion=await readInspectionCompletions(tx,[receipt.id]);assert.equal(completion.length,1);assert.equal(classifyRequestCompletion(receipt,completion),'completed');
  assert.deepEqual(await readInspectionCompletions(tx,['a'.repeat(64)]),[]);
  const access=await tx.$queryRaw<{audit:boolean;users:boolean;licenses:boolean}[]>`SELECT has_table_privilege(current_user,'public.audit_logs','SELECT') AS audit,has_table_privilege(current_user,'public.users','SELECT') AS users,has_table_privilege(current_user,'public.system_modules','SELECT') AS licenses`;
  assert.deepEqual(access,[{audit:false,users:false,licenses:false}]);
  throw rollback;
 },{timeout:15000}),error=>error===rollback);
 console.log('Rollback-only least-privilege role accepted; base audit, users and license tables inaccessible.');

 // A bulk customer renewal uses actual PostgreSQL, exact approved request scope and
 // atomic status completion. These grants and actors are disposable CI records.
 const customerActor=await db.user.findFirstOrThrow({where:{status:'active',isVendorAdmin:false,userRoles:{some:{roleId:adminRole.id}}}});
 const repair=await db.systemModule.findUniqueOrThrow({where:{code:'repairs'}});
 const assetNow=await db.systemModule.findUniqueOrThrow({where:{code:'assets'}});
 const fixtureDates={validFrom:new Date(Date.now()-86400000).toISOString(),validUntil:new Date(Date.now()+86400000*10).toISOString()};
 for(const code of ['repairs','assets']){
  const manifest=make({code,action:'grant',...fixtureDates}),preview=await executeVendorOperation(db,manifest,'--preview');
  await executeVendorOperation(db,manifest,'--apply',preview.digest);
 }
 const intent={requestId:randomUUID(),months:3,moduleIds:[repair.id,assetNow.id].sort()};
 const requests=await Promise.allSettled([submitModuleRenewal(customerActor.id,intent,db),submitModuleRenewal(customerActor.id,{...intent,requestId:randomUUID()},db)]);
 assert.equal(requests.filter(r=>r.status==='fulfilled').length,1);
 const created=requests.find(r=>r.status==='fulfilled');assert.ok(created?.status==='fulfilled');
 const saved=created.value,actualIntent={...intent,requestId:saved.id};
 await verifyVendorConsoleServiceFixture(db,customer,receipt,url!,saved.id);
 assert.deepEqual(await submitModuleRenewal(customerActor.id,actualIntent,db),saved);
 assert.equal((await listModuleRenewals(db)).find(r=>r.id===saved.id)?.status,'pending');
 const renewalSnapshot=await inspectVendorCustomer(db,customer);
 const bulkDraft=createCustomerRenewalDraft(customer,{id:'ci-requester',customers:[customer.id],tokenHash:'a'.repeat(64),requesterActors:{[customer.id]:actor.id}},renewalSnapshot,saved);
 const bulkReceipt=ledger.submit(bulkDraft);
 const bulkPreview=await executeVendorOperation(db,bulkDraft.manifest,'--preview');
 await assert.rejects(executeVendorOperation(db,bulkDraft.manifest,'--apply',bulkPreview.digest),/Signed renewal approval/);
 const bulkApproval={operators:['ci-requester','ci-approver'],approvalFingerprint:'f'.repeat(64),requestId:bulkReceipt.id,expiresAt:new Date(Date.now()+60000).toISOString()};
 await executeVendorOperation(db,bulkDraft.manifest,'--apply',bulkPreview.digest,bulkApproval);
 assert.equal((await listModuleRenewals(db)).find(r=>r.id===saved.id)?.status,'completed');
 const afterBulk=await db.systemModule.findMany({where:{id:{in:intent.moduleIds}}});
 for(const mod of afterBulk)assert.equal(mod.validUntil?.toISOString(),bulkDraft.manifest.changes.find(x=>x.code===mod.code)?.validUntil);
 await assert.rejects(executeVendorOperation(db,bulkDraft.manifest,'--apply',bulkPreview.digest,bulkApproval));
 const cancelIntent={...intent,requestId:randomUUID()};
 await submitModuleRenewal(customerActor.id,cancelIntent,db);
 assert.equal((await cancelModuleRenewal(customerActor.id,cancelIntent.requestId,db)).status,'cancelled');
 assert.equal((await cancelModuleRenewal(customerActor.id,cancelIntent.requestId,db)).status,'cancelled');
 assert.equal((await listModuleRenewals(db)).find(r=>r.id===cancelIntent.requestId)?.status,'cancelled');
 await assert.rejects(cancelModuleRenewal(customerActor.id,saved.id,db),/Only pending/);
 // The renewal inbox projection is independently readable, but its base table
 // and all write privileges remain unavailable to the console role.
 await assert.rejects(db.$transaction(async tx=>{
  await tx.$executeRaw`CREATE ROLE iassetspro_ci_renewal_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`;
  await tx.$executeRaw`GRANT USAGE ON SCHEMA public TO iassetspro_ci_renewal_reader`;
  await tx.$executeRaw`GRANT SELECT ON public.vendor_inspection_company,public.vendor_inspection_modules,public.vendor_inspection_completions,public.vendor_inspection_module_renewals TO iassetspro_ci_renewal_reader`;
  await tx.$executeRaw`SET LOCAL ROLE iassetspro_ci_renewal_reader`;
  await verifyInspectionRole(tx,{customerId:customer.id,host:target.hostname,port:Number(target.port||5432),database:customer.database,user:'iassetspro_ci_renewal_reader'});
  const observed=await tx.$queryRaw<{status:string}[]>`SELECT status FROM public.vendor_inspection_module_renewals WHERE id=${saved.id}::uuid`;
  assert.deepEqual(observed,[{status:'completed'}]);
  const privileges=await tx.$queryRaw<{base:boolean;write:boolean}[]>`SELECT has_table_privilege(current_user,'public.module_renewal_requests','SELECT') AS base,has_table_privilege(current_user,'public.vendor_inspection_module_renewals','INSERT,UPDATE,DELETE') AS write`;
  assert.deepEqual(privileges,[{base:false,write:false}]);
  throw rollback;
 },{timeout:15000}),error=>error===rollback);
 console.log('Bulk renewal PostgreSQL race, idempotency, exact signed completion and replay denial verified.');
 // Entire payment-to-renewal flow against actual isolated PostgreSQL,
 // synthetic Paystack responses and a sandbox-only commercial journal. No
 // external request, real checkout, production key or production database.
 const autoIntent={requestId:randomUUID(),months:3,moduleIds:[assetNow.id]};
 const autoRequest=await submitModuleRenewal(customerActor.id,autoIntent,db);
 const paymentNow=new Date(),policyRevision='ci-sandbox-auto-renewal',expires=new Date(paymentNow.getTime()+3600000).toISOString();
 const autoReference='renewal-'+autoRequest.id;
 const autoQuote={version:1,requestId:autoRequest.id,customerId:customer.id,companyId:customer.companyId,requestDigest:renewalRequestDigest(autoRequest),months:3,invoiceId:'ci-auto-invoice',currency:'GHS',amountMinor:500,provider:'paystack',environment:'test',reference:autoReference,policyRevision,issuedAt:paymentNow.toISOString(),expiresAt:expires};
 const autoEnvelope={quote:autoQuote,signature:sign(null,renewalPaymentQuoteSigningBytes(autoQuote),requester.privateKey).toString('base64')};
 const autoPolicy={version:1,revision:policyRevision,environment:'test',provider:'paystack',customerId:customer.id,companyId:customer.companyId,actorId:actor.id,currency:'GHS',maxAmountMinor:1000,allowedModules:['assets'],allowedMonths:[3],issuedAt:paymentNow.toISOString(),expiresAt:expires};
 const autoBytes=autoRenewalPolicySigningBytes(autoPolicy);
 const autoAuthorization={policy:autoPolicy,signatures:[{id:'ci-requester',signature:sign(null,autoBytes,requester.privateKey).toString('base64')},{id:'ci-approver',signature:sign(null,autoBytes,approver.privateKey).toString('base64')}]};
 const autoAuthorities={requester:{id:'ci-requester',key:requester.publicKey},approver:{id:'ci-approver',key:approver.publicKey}};
 const quotePolicy={revision:policyRevision,environment:'test' as const,key:requester.publicKey,customers:[customer.id],maxAmountMinor:1000};
 const start=autoRequest.items[0].validUntil,termEnd=extendUtc(new Date(start),3),at=paymentNow.toISOString();
 let syntheticJournal:Buffer=Buffer.from(JSON.stringify([{id:'ci-price',at,actor:'ci-requester',kind:'price',packageId:'ci-assets',priceId:'ci-price-v1',currency:'GHS',amount:500,modules:['assets']},{id:'ci-term-event',at,actor:'ci-requester',kind:'subscription',customerId:customer.id,subscriptionId:'ci-term',priceId:'ci-price-v1',startsAt:start,endsAt:termEnd},{id:'ci-invoice-event',at,actor:'ci-requester',kind:'invoice',customerId:customer.id,subscriptionId:'ci-term',invoiceId:'ci-auto-invoice',dueAt:expires}]));
 const autoRegister=createRenewalCheckoutRegister(mkdtempSync(join(tmpdir(),'ci-auto-renewal-')),process.getuid!());
 const providerSecret='sk_test_synthetic_fixture_only',email='synthetic@example.invalid';
 process.env.IASSETSPRO_AUTO_RENEWAL_SANDBOX='true';
 const preReservationDraft=createCustomerRenewalDraft(customer,{id:'ci-requester',customers:[customer.id],tokenHash:'a'.repeat(64),requesterActors:{[customer.id]:actor.id}},await inspectVendorCustomer(db,customer),autoRequest,paymentNow);
 const persistedReservation=await reserveSandboxRenewalCheckout(db,{envelope:autoEnvelope,policy:quotePolicy,customer,request:autoRequest,journal:syntheticJournal,authorization:autoAuthorization,authorities:autoAuthorities,actorId:actor.id,now:paymentNow});
 assert.equal(persistedReservation.status,'checkout_pending');
 assert.equal((await listModuleRenewals(db)).find(r=>r.id===autoRequest.id)?.status,'checkout_pending');
 await assert.rejects(executeVendorOperation(db,preReservationDraft.manifest,'--preview'),/checkout reservation/i);
 await assert.rejects(executeVendorOperation(db,preReservationDraft.manifest,'--preview',undefined,undefined,{...persistedReservation,quoteDigest:'0'.repeat(64)}),/reservation differs/i);
 const common={envelope:autoEnvelope,policy:quotePolicy,customer,request:autoRequest,reservation:persistedReservation,journal:syntheticJournal,providerSecret,email,now:paymentNow,register:autoRegister};
 const checkout=await initializeRenewalCheckout({...common,transport:async()=>new Response(JSON.stringify({status:true,data:{authorization_url:'https://checkout.paystack.com/ci-fixture',reference:autoReference}}),{status:200,headers:{'content-type':'application/json'}})});
 assert.equal(checkout.status,'checkout_ready');
 const webhook=Buffer.from(JSON.stringify({event:'charge.success',data:{reference:autoReference,status:'success',domain:'test',currency:'GHS',amount:500}}));
 const webhookTime=Math.floor(paymentNow.getTime()/1000),webhookSecret='whsec_synthetic_ci_fixture',webhookKey='whk_ci_fixture';
 const signature='t='+webhookTime+',v1='+webhookKey+':'+createHmac('sha512',webhookSecret).update(webhookTime+'.').update(webhook).digest('hex');
 const transport:typeof fetch=async()=>new Response(JSON.stringify({status:true,data:{status:'success',reference:autoReference,domain:'test',currency:'GHS',amount:500}}),{status:200,headers:{'content-type':'application/json'}});
 let actualReceipt:RequestReceipt|undefined,expectedCompletion:ExpectedRequestCompletion|undefined,applyCount=0;
 process.env.IASSETSPRO_AUTO_RENEWAL_SANDBOX='true';
 try{
  const guard={
   sandboxOnly:true as const,actorId:actor.id,
   assertRecoveryAndFence:async()=>{assert.equal(process.env.CI,'true');assert.equal(target.pathname,'/repairs_standalone_uat');assert.equal(customer.environment,'staging');},
   loadCurrent:async()=>{
    const rows=await db.$queryRaw<{id:string;status:CheckoutReservation['status'];reference:string;quoteDigest:string}[]>`SELECT id::text,status,"checkoutReference" AS reference,"checkoutQuoteDigest" AS "quoteDigest" FROM public.module_renewal_requests WHERE id=${autoRequest.id}::uuid AND "companyId"=${customer.companyId}`;
    const r=rows[0];return {request:(await listModuleRenewals(db)).find(x=>x.id===autoRequest.id)!,reservation:r?.status==='checkout_pending'?{status:r.status,requestId:r.id,reference:r.reference,quoteDigest:r.quoteDigest}:null,snapshot:await inspectVendorCustomer(db,customer)};
   },
   commercial:{readCurrent:()=>syntheticJournal,retainReview:()=>{},replaceCurrent:(_digest:string,next:Buffer)=>{syntheticJournal=next;}},
   preview:async(manifest:SandboxPaymentAuthorization['draft']['manifest'],reservation:CheckoutReservation)=>executeVendorOperation(db,manifest,'--preview',undefined,undefined,reservation),
   apply:async(approved:SandboxPaymentAuthorization)=>{
    applyCount++;actualReceipt=ledger.submit(approved.draft);
    expectedCompletion={digest:approved.planDigest,approvalFingerprint:approved.fingerprint,operators:approved.operators,authorizationType:'sandbox_payment_confirmed',policyFingerprint:approved.policyFingerprint,paymentFingerprint:approved.paymentFingerprint,checkoutQuoteDigest:approved.reservation.quoteDigest};
    return executeVendorOperation(db,approved.draft.manifest,'--apply',approved.planDigest,{operators:approved.operators,approvalFingerprint:approved.fingerprint,expiresAt:approved.expiresAt,requestId:actualReceipt.id,authorizationType:'sandbox_payment_confirmed',policyFingerprint:approved.policyFingerprint,paymentFingerprint:approved.paymentFingerprint,checkoutQuoteDigest:approved.reservation.quoteDigest},approved.reservation);
   },
   observeCompletion:async(c:{fingerprint:string})=>{
    if(!actualReceipt||!expectedCompletion||c.fingerprint!==expectedCompletion.approvalFingerprint)return false;
    const state=await db.$queryRaw<{status:string;reference:string;digest:string}[]>`SELECT status,"checkoutReference" AS reference,"checkoutQuoteDigest" AS digest FROM public.module_renewal_requests WHERE id=${autoRequest.id}::uuid AND "companyId"=${customer.companyId}`;
    return state.length===1&&state[0].status==='completed'&&state[0].reference===persistedReservation.reference&&state[0].digest===persistedReservation.quoteDigest&&(await inspectRequestStatuses(db,customer,[actualReceipt],undefined,new Map([[actualReceipt.id,expectedCompletion]]))).get(actualReceipt.id)==='completed';
   }
  };
  const input={...common,authorization:autoAuthorization,authorities:autoAuthorities,webhook,signature,signing:{keys:[{id:webhookKey,secret:webhookSecret}]},transport};
  const deps={withProtectedGuard:async<T>(cb:(g:typeof guard)=>Promise<T>)=>cb(guard)};
  assert.equal((await executeSandboxAutoRenewal(input,deps)).status,'completed');
  assert.equal((await executeSandboxAutoRenewal(input,deps)).status,'already_completed');
  assert.equal(applyCount,1);
  assert.equal((await listModuleRenewals(db)).find(r=>r.id===autoRequest.id)?.status,'completed');
  assert.equal((await db.systemModule.findUniqueOrThrow({where:{id:assetNow.id}})).validUntil?.toISOString(),termEnd);
  assert.equal(JSON.parse(syntheticJournal.toString('utf8')).filter((e:{kind:string;reference?:string})=>e.kind==='payment'&&e.reference===autoReference).length,1);
  console.log('Sandbox persisted checkout reservation, Paystack checkout, webhook + independent provider verification, exact settlement and PostgreSQL auto-renewal completed once; replay not applied.');
  // A separate reserved checkout with no provider call cannot be withdrawn
  // or converted into a manual renewal while its outcome is uncertain.
  const reservedIntent={requestId:randomUUID(),months:3,moduleIds:[repair.id]};
  const reservedRequest=await submitModuleRenewal(customerActor.id,reservedIntent,db);
  const reserveNow=new Date(),reserveExpires=new Date(reserveNow.getTime()+3600000).toISOString();
  const reserveQuote={...autoQuote,requestId:reservedRequest.id,requestDigest:renewalRequestDigest(reservedRequest),invoiceId:'ci-reserve-invoice',reference:'renewal-'+reservedRequest.id,issuedAt:reserveNow.toISOString(),expiresAt:reserveExpires};
  const reserveEnvelope={quote:reserveQuote,signature:sign(null,renewalPaymentQuoteSigningBytes(reserveQuote),requester.privateKey).toString('base64')};
  const reservePolicy={...autoPolicy,allowedModules:['repairs'],issuedAt:reserveNow.toISOString(),expiresAt:reserveExpires};
  const reserveBytes=autoRenewalPolicySigningBytes(reservePolicy);
  const reserveAuthorization={policy:reservePolicy,signatures:[{id:'ci-requester',signature:sign(null,reserveBytes,requester.privateKey).toString('base64')},{id:'ci-approver',signature:sign(null,reserveBytes,approver.privateKey).toString('base64')}]};
  const reserveStart=reservedRequest.items[0].validUntil,rAt=reserveNow.toISOString();
  const reserveJournal=Buffer.from(JSON.stringify([{id:'ci-r-price',at:rAt,actor:'ci-requester',kind:'price',packageId:'ci-repairs',priceId:'ci-r-price-v1',currency:'GHS',amount:500,modules:['repairs']},{id:'ci-r-term-event',at:rAt,actor:'ci-requester',kind:'subscription',customerId:customer.id,subscriptionId:'ci-r-term',priceId:'ci-r-price-v1',startsAt:reserveStart,endsAt:extendUtc(new Date(reserveStart),3)},{id:'ci-r-invoice-event',at:rAt,actor:'ci-requester',kind:'invoice',customerId:customer.id,subscriptionId:'ci-r-term',invoiceId:reserveQuote.invoiceId,dueAt:reserveExpires}]));
  const reserveInput={envelope:reserveEnvelope,policy:quotePolicy,customer,request:reservedRequest,journal:reserveJournal,authorization:reserveAuthorization,authorities:autoAuthorities,actorId:actor.id,now:reserveNow};
  const staleManualDraft=createCustomerRenewalDraft(customer,{id:'ci-requester',customers:[customer.id],tokenHash:'a'.repeat(64),requesterActors:{[customer.id]:actor.id}},await inspectVendorCustomer(db,customer),reservedRequest,reserveNow);
  const earlier=await executeVendorOperation(db,staleManualDraft.manifest,'--preview');
  const reserved=await reserveSandboxRenewalCheckout(db,reserveInput);
  assert.equal(reserved.status,'checkout_pending');
  assert.deepEqual(await reserveSandboxRenewalCheckout(db,reserveInput),reserved);
  assert.equal((await listModuleRenewals(db)).find(r=>r.id===reservedRequest.id)?.status,'checkout_pending');
  await assert.rejects(cancelModuleRenewal(customerActor.id,reservedRequest.id,db),/Only pending/);
  await assert.rejects(submitModuleRenewal(customerActor.id,{...reservedIntent,requestId:randomUUID()},db),/pending renewal/);
  await assert.rejects(executeVendorOperation(db,staleManualDraft.manifest,'--apply',earlier.digest,{...bulkApproval,requestId:'a'.repeat(64)}),/pending checkout reservation|not pending/i);
  const unrelated=make({code:'repairs',action:'revoke'});await assert.rejects(executeVendorOperation(db,unrelated,'--preview'),/pending checkout reservation/i);
  await assert.rejects(executeVendorOperation(db,unrelated,'--apply','0'.repeat(64)),/pending checkout reservation/i);
  const unchanged=await db.systemModule.findUniqueOrThrow({where:{id:repair.id}});
  assert.equal(unchanged.validUntil?.toISOString(),reserveStart);
  console.log('Checkout reservation persists exact quote; cancellation, duplicate request and stale manual renewal refused; no provider call or license change.');
 }finally{delete process.env.IASSETSPRO_AUTO_RENEWAL_SANDBOX;}
 // After the isolated vendor lifecycle, exercise the exact production refresh.
 const entitlements=()=>db.systemModule.findMany({orderBy:{code:'asc'},select:{id:true,code:true,isSystemLicensed:true,licenseKey:true,validFrom:true,validUntil:true,companyModules:{orderBy:{id:'asc'},select:{id:true,companyId:true,isActive:true,isEnabled:true,licensedAt:true,licensedBy:true,activatedAt:true,activatedBy:true,activationLocked:true}}}});
 const prior=await entitlements();
 const refresh=spawnSync('bun',['run','prisma/seed-reference-data.ts'],{stdio:'inherit',env:process.env});
 assert.equal(refresh.status,0,'Reference refresh must succeed');
 const refreshed=await entitlements();
 const byCode=new Map(refreshed.map(m=>[m.code,m]));
 for(const previous of prior) assert.deepEqual(byCode.get(previous.code),previous,'Entitlement changed during reference refresh: '+previous.code);
 for(const added of refreshed.filter(m=>!prior.some(p=>p.code===m.code))) if(!['core','modules'].includes(added.code)){assert.equal(added.isSystemLicensed,false);assert.equal(added.companyModules.length,0);}
 console.log('Reference refresh preserved existing vendor and company entitlements.');
 console.log('Vendor entitlement fixture: preview, target/actor rejection, stale digest denial, renewal preserving activation, revoke, regrant without activation and signed approval audit records verified.');
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.$disconnect());
