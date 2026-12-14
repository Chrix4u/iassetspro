// @vitest-environment node
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe,it,expect,vi} from 'vitest';
import {buildVendorPlan,parseVendorManifest} from '../vendor-entitlement-plan';
import {parseRequestReceipt} from '../vendor-request-ledger';
import {buildOwnerReviewArtifact,readOwnerReviewArtifact} from '../vendor-owner-review';
import {parseOwnerAuthorizationPolicy,ownerAuthorizationSigningBytes,verifyOwnerLicenseAuthorization} from '../vendor-owner-authorization';
import {executeOwnerLicenseJob} from '../vendor-owner-execution';
import {createExecutionAttempts} from '../vendor-execution-attempts';
import {classifyRequestCompletion} from '../vendor-request-status';
import {prepareCustomerInstallation} from '../customer-installation-plan';
import {recoveryKinds,parseRecoveryManifest,recoveryManifestDigest} from '../customer-recovery-evidence';
import type {VendorCustomer} from '../vendor-customer-registry';
const now=()=>new Date('2026-12-14T12:02:00.000Z');
const plan=prepareCustomerInstallation({version:1,customerId:'fixture',hostname:'fixture.example.test',environment:'staging',release:'a'.repeat(40),databasePort:5432,appPort:3101,redisPort:6401,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[],reservedPaths:[],serviceNames:[],osAccounts:[]});
const customer:VendorCustomer={id:'fixture',companyId:'company',database:plan.allocation.bootstrap.database,hostname:plan.allocation.hostname,environment:'staging',profile:'full'};
const target={customerId:customer.id,host:plan.allocation.bootstrap.host,port:plan.allocation.bootstrap.port,database:customer.database};
const manifest={database:customer.database,companyId:customer.companyId,actorId:'actor',reference:'contract',changes:[{code:'assets',action:'grant',validFrom:'2026-12-14T00:00:00.000Z',validUntil:'2027-01-07T00:00:00.000Z'}]};
const draft={draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'fixture-owner',manifest};
const receipt=parseRequestReceipt({version:1,id:createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),createdAt:'2026-12-14T11:00:00.000Z',status:'unsigned',draft});
const observed=new Date('2026-12-14T12:00:00.000Z');
const preview=JSON.parse(JSON.stringify({mode:'--preview',company:{id:customer.companyId,companyName:'Fixture'},...buildVendorPlan(parseVendorManifest(manifest),[{id:'asset',code:'assets',isSystemLicensed:false,validFrom:null,validUntil:null,updatedAt:observed,companyModules:[]}],observed)}));
const review=buildOwnerReviewArtifact(receipt,preview,customer,target,observed);
const projection=readOwnerReviewArtifact(review,receipt,customer,target,now());
const pair=generateKeyPairSync('ed25519');
const policy=parseOwnerAuthorizationPolicy({version:1,brokerId:'fixture-broker',publicKey:pair.publicKey.export({format:'der',type:'spki'}).toString('base64'),revision:'b'.repeat(64),ownerId:draft.requestedBy,credentialRevision:'c'.repeat(64),customers:{fixture:'actor'}});
const payload={version:1,kind:'owner_license_authorization',brokerId:policy.brokerId,policyRevision:policy.revision,ownerId:policy.ownerId,credentialRevision:policy.credentialRevision,requestId:receipt.id,customerId:customer.id,reviewFingerprint:projection.reviewFingerprint,planDigest:projection.planDigest,challengeId:'d'.repeat(64),sessionBinding:'e'.repeat(64),authentication:'fresh_password_and_active_totp',confirmedAt:'2026-12-14T12:01:00.000Z',issuedAt:'2026-12-14T12:01:05.000Z',expiresAt:'2026-12-14T12:05:00.000Z'};
const envelope={payload,signature:sign(null,ownerAuthorizationSigningBytes(payload),pair.privateKey).toString('base64')};
const approval=verifyOwnerLicenseAuthorization(envelope,policy,receipt,review,customer,target,now());
const input={receipt,review,envelope,customer,target,mode:'--apply' as const,approvedFingerprint:approval.approvalFingerprint};
const m={version:1,customerId:customer.id,database:customer.database,release:plan.allocation.release,planDigest:plan.digest,capturedAt:'2026-12-14T08:00:00.000Z',artifacts:recoveryKinds.map(kind=>({kind,sha256:'f'.repeat(64),bytes:100}))};
const recovery={version:1,status:'restore_verified',manifest:m,manifestDigest:recoveryManifestDigest(parseRecoveryManifest(m,plan)),restoredAt:'2026-12-14T09:00:00.000Z',restoreDatabase:'iassetspro_restore_fixture',restoreHostId:'restore-host',sourceHostId:'source-host',checks:{databaseRestored:true,databaseIntegrity:true,storageRestored:true,configurationRestored:true,runtimeVerified:true,applicationSmokePassed:true,offHostCopyVerified:true},reviewedBy:'fixture-reviewer',reference:'fixture'};
type Guard=Parameters<Parameters<typeof executeOwnerLicenseJob>[1]['withGuard']>[1] extends (g:infer G)=>unknown?G:never;
function fixture(overrides:Partial<Guard>={}){
 const executor={preview:vi.fn(async()=>({digest:approval.digest})),apply:vi.fn(async()=>({})),status:vi.fn<()=>Promise<string>>().mockResolvedValueOnce('not-confirmed').mockResolvedValue('completed')};
 const assertFence=vi.fn(async()=>{}),claimOnce=vi.fn(async()=>{});
 const guard:Guard={plan,activeRelease:plan.allocation.release,recoveryEvidence:recovery,currentPolicy:()=>policy,verifyArtifact:async()=>({sha256:'f'.repeat(64),bytes:100}),assertFence,claimOnce,executor,...overrides};
 const withGuard=async <T,>(_:VendorCustomer,run:(g:Guard)=>Promise<T>)=>run(guard);
 return {executor,assertFence,claimOnce,guard,withGuard};
}
describe('independently verified owner transaction authorization',()=>{
 it('requires the exact independently signed current owner evidence',()=>{
  expect(approval).toMatchObject({authorizationType:'owner_mfa',operators:[policy.ownerId],requestId:receipt.id,digest:projection.planDigest});
  for(const altered of [{...envelope,payload:{...payload,planDigest:'0'.repeat(64)}},{...envelope,payload:{...payload,authentication:'recovery_code'}},{...envelope,payload:{...payload,sessionBinding:'1'.repeat(64)}}])expect(()=>verifyOwnerLicenseAuthorization(altered,policy,receipt,review,customer,target,now())).toThrow();
  for(const changed of [{...policy,revision:'0'.repeat(64)},{...policy,credentialRevision:'0'.repeat(64)},{...policy,customers:{fixture:'other'}},{...policy,ownerId:'other'}])expect(()=>verifyOwnerLicenseAuthorization(envelope,changed,receipt,review,customer,target,now())).toThrow();
  expect(()=>verifyOwnerLicenseAuthorization(envelope,policy,receipt,review,customer,target,new Date(payload.expiresAt))).toThrow();
  expect(()=>verifyOwnerLicenseAuthorization(envelope,policy,receipt,review,customer,{...target,port:6432},now())).toThrow();
  expect(()=>verifyOwnerLicenseAuthorization({payload},policy,receipt,review,customer,target,now())).toThrow();
 });
 it('checks without mutation and applies once only after a durable claim and fence',async()=>{
  const c=fixture();await expect(executeOwnerLicenseJob({...input,mode:'--check'},c,now)).resolves.toMatchObject({status:'ready-for-authorized-operator'});
  expect(c.executor.apply).not.toHaveBeenCalled();expect(c.claimOnce).not.toHaveBeenCalled();
  const f=fixture();await expect(executeOwnerLicenseJob(input,f,now)).resolves.toMatchObject({status:'completed',authorizationType:'owner_mfa'});
  expect(f.claimOnce).toHaveBeenCalledWith(approval);expect(f.assertFence).toHaveBeenCalledTimes(2);expect(f.executor.apply).toHaveBeenCalledOnce();
 });
 it('fails closed on recovery, fence, stale plan, and changing authorization',async()=>{
  for(const override of [{recoveryEvidence:null},{assertFence:async()=>{throw new Error('fence');}},{claimOnce:async()=>{throw new Error('already claimed');}}]){
   const f=fixture(override);await expect(executeOwnerLicenseJob(input,f,now)).rejects.toThrow();expect(f.executor.apply).not.toHaveBeenCalled();
  }
  const stale=fixture();stale.executor.preview.mockResolvedValue({digest:'0'.repeat(64)});await expect(executeOwnerLicenseJob(input,stale,now)).rejects.toThrow(/plan changed/);expect(stale.executor.apply).not.toHaveBeenCalled();
  let reads=0;const revoked=fixture({currentPolicy:()=>++reads===1?policy:{...policy,credentialRevision:'0'.repeat(64)}});await expect(executeOwnerLicenseJob(input,revoked,now)).rejects.toThrow();expect(revoked.executor.apply).not.toHaveBeenCalled();
 });
 it('never retries after an uncertain write; recognizes exact reconciliation',async()=>{
  const f=fixture();f.executor.apply.mockRejectedValue(new Error('response lost'));await expect(executeOwnerLicenseJob(input,f,now)).resolves.toMatchObject({status:'completed-after-reconciliation'});expect(f.executor.apply).toHaveBeenCalledOnce();
  const unknown=fixture();unknown.executor.status.mockReset().mockResolvedValue('not-confirmed');await expect(executeOwnerLicenseJob(input,unknown,now)).rejects.toThrow(/reconcile manually/);expect(unknown.executor.apply).toHaveBeenCalledOnce();
 });
 it('shares the one-shot request ledger across authorization routes',()=>{
  const root=mkdtempSync(join(tmpdir(),'iap-owner-claim-fixture-'));
  try{const claims=createExecutionAttempts(root,process.getuid!());claims.claimOwner(approval,now());expect(claims.has(receipt.id)).toBe(true);expect(()=>claims.claimOwner(approval,now())).toThrow();}finally{rmSync(root,{recursive:true,force:true});}
 });
 it('records distinct owner audit evidence without accepting single-signer legacy completion',()=>{
  const a={authorizationType:approval.authorizationType,requestId:receipt.id,operators:approval.operators,approvalFingerprint:approval.approvalFingerprint,policyRevision:approval.policyRevision,brokerId:approval.brokerId,reviewFingerprint:approval.reviewFingerprint};
  const event={reference:manifest.reference,digest:approval.digest,approval:a,modules:['assets']};
  const row={entityId:receipt.id,userId:manifest.actorId,createdAt:now(),newValues:JSON.stringify(event)};
  const expected={...a,digest:approval.digest};
  expect(classifyRequestCompletion(receipt,[row],expected)).toBe('completed');
  expect(classifyRequestCompletion(receipt,[row],{...expected,authorizationType:undefined})).toBe('review-required');
  expect(classifyRequestCompletion(receipt,[{...row,newValues:JSON.stringify({...event,approval:{...a,authorizationType:undefined}})}])).toBe('review-required');
 });
});
