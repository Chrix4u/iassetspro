import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {describe,it,expect,vi} from 'vitest';
import {prepareCustomerInstallation} from '../customer-installation-plan';
import {recoveryKinds,recoveryManifestDigest,parseRecoveryManifest} from '../customer-recovery-evidence';
import {approvalSigningBytes,parseApprovalAuthorities} from '../vendor-license-approval';
import {executePortalLicenseJob} from '../vendor-portal-execution';
import type {VendorCustomer} from '../vendor-customer-registry';

const now=()=>new Date('2026-12-14T10:00:00.000Z');
const plan=prepareCustomerInstallation({version:1,customerId:'fixture',hostname:'fixture.example.test',environment:'staging',release:'a'.repeat(40),databasePort:5432,appPort:3101,redisPort:6401,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[],reservedPaths:[],serviceNames:[],osAccounts:[]});
const customer:VendorCustomer={id:'fixture',environment:'staging',database:plan.allocation.bootstrap.database,companyId:'company',hostname:plan.allocation.hostname,profile:'full'};
const target={host:plan.allocation.bootstrap.host,port:plan.allocation.bootstrap.port,database:customer.database};
const manifest={database:customer.database,companyId:customer.companyId,actorId:'fixture-actor',reference:'fixture',changes:[{code:'assets',action:'grant',validFrom:'2026-12-14T08:00:00.000Z',validUntil:'2027-01-07T01:36:00.000Z'}]};
const draft={draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'requester',manifest};
const receipt={version:1,id:createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),createdAt:'2026-12-14T08:00:00.000Z',status:'unsigned',draft};
const pairs=[generateKeyPairSync('ed25519'),generateKeyPairSync('ed25519')];
const authorities=parseApprovalAuthorities({version:1,authorities:pairs.map((p,i)=>({id:i?'approver':'requester',role:i?'approver':'requester',publicKey:p.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{fixture:i?'reviewer-actor':'fixture-actor'}}))});
const payload={version:2,requestId:receipt.id,customerId:customer.id,environment:customer.environment,hostname:customer.hostname,databaseHost:target.host,databasePort:target.port,manifest,planDigest:'a'.repeat(64),issuedAt:'2026-12-14T09:00:00.000Z',expiresAt:'2026-12-14T11:00:00.000Z'};
const bytes=approvalSigningBytes(payload),fingerprint=createHash('sha256').update(bytes).digest('hex');
const envelope={payload,signatures:pairs.map((p,i)=>({operatorId:i?'approver':'requester',signature:sign(null,bytes,p.privateKey).toString('base64')}))};
const handoff={version:1,receipt,envelope,fingerprint,submittedAt:'2026-12-14T09:30:00.000Z',submittedBy:'requester',expiresAt:payload.expiresAt};
const input={handoff,customer,target,mode:'--apply' as const,approvedFingerprint:fingerprint};
const m={version:1,customerId:customer.id,database:customer.database,release:plan.allocation.release,planDigest:plan.digest,capturedAt:'2026-12-14T08:00:00.000Z',artifacts:recoveryKinds.map(kind=>({kind,sha256:'b'.repeat(64),bytes:100}))};
const recovery={version:1,status:'restore_verified',manifest:m,manifestDigest:recoveryManifestDigest(parseRecoveryManifest(m,plan)),restoredAt:'2026-12-14T09:00:00.000Z',restoreDatabase:'iassetspro_restore_fixture',restoreHostId:'restore-host',sourceHostId:'source-host',checks:{databaseRestored:true,databaseIntegrity:true,storageRestored:true,configurationRestored:true,runtimeVerified:true,applicationSmokePassed:true,offHostCopyVerified:true},reviewedBy:'fixture-reviewer',reference:'fixture'};
type Guard=Parameters<Parameters<typeof executePortalLicenseJob>[1]['withGuard']>[1] extends (g:infer G)=>unknown?G:never;
function fixture(overrides:Partial<Guard>={}){
 const executor={preview:vi.fn(async()=>({digest:payload.planDigest})),apply:vi.fn(async()=>({})),status:vi.fn<()=>Promise<string>>().mockResolvedValueOnce('not-confirmed').mockResolvedValue('completed')};
 const assertDrained=vi.fn(async()=>{}),verifyArtifact=vi.fn(async()=>({sha256:'b'.repeat(64),bytes:100}));
 const guard:Guard={plan,activeRelease:plan.allocation.release,recoveryEvidence:recovery,authorities,verifyArtifact,assertDrained,executor,...overrides};
 const guardEntered=vi.fn();
 const withGuard=async <T,>(_:VendorCustomer,run:(g:Guard)=>Promise<T>)=>{guardEntered();return run(guard);};
 return {executor,assertDrained,verifyArtifact,guard,withGuard,guardEntered};
}
describe('protected portal licensing execution',()=>{
 it('checks the exact customer, approval and recovery artifacts without mutation',async()=>{
  const f=fixture();await expect(executePortalLicenseJob({...input,mode:'--check',approvedFingerprint:undefined},f,now)).resolves.toMatchObject({status:'ready-for-authorized-operator',recoveryManifestDigest:recovery.manifestDigest});expect(f.verifyArtifact).toHaveBeenCalledTimes(4);expect(f.executor.apply).not.toHaveBeenCalled();expect(f.assertDrained).not.toHaveBeenCalled();
 });
 it('applies once under the trusted guard and confirms exact completion',async()=>{
  const f=fixture();await expect(executePortalLicenseJob(input,f,now)).resolves.toMatchObject({status:'completed',approvalFingerprint:fingerprint});expect(f.assertDrained).toHaveBeenCalledOnce();expect(f.executor.apply).toHaveBeenCalledOnce();
 });
 it('rejects foreign requests and unapproved execution before acquiring the guard',async()=>{
  for(const bad of [{...input,customer:{...customer,id:'other'}},{...input,approvedFingerprint:'c'.repeat(64)}]){const f=fixture();await expect(executePortalLicenseJob(bad,f,now)).rejects.toThrow();expect(f.guardEntered).not.toHaveBeenCalled();}
 });
 it('rejects an incorrect current release, missing recovery evidence, or altered artifact before querying the database',async()=>{
  for(const override of [{activeRelease:'c'.repeat(40)},{recoveryEvidence:null},{recoveryEvidence:{...recovery,checks:{...recovery.checks,offHostCopyVerified:false}}},{verifyArtifact:async()=>({sha256:'f'.repeat(64),bytes:100})}]){const f=fixture(override);await expect(executePortalLicenseJob(input,f,now)).rejects.toThrow();expect(f.executor.status).not.toHaveBeenCalled();expect(f.executor.apply).not.toHaveBeenCalled();}
 });
 it('rejects mismatched signed metadata or invalid approvals',async()=>{
  for(const bad of [{...handoff,expiresAt:'2026-12-14T10:30:00.000Z'},{...handoff,envelope:{...envelope,signatures:[envelope.signatures[0],envelope.signatures[0]]}}]){const f=fixture();await expect(executePortalLicenseJob({...input,handoff:bad},f,now)).rejects.toThrow();expect(f.executor.apply).not.toHaveBeenCalled();}
 });
 it('never writes if the worker cannot establish a drain fence',async()=>{
  const f=fixture({assertDrained:async()=>{throw new Error('Drain unavailable');}});await expect(executePortalLicenseJob(input,f,now)).rejects.toThrow(/Drain unavailable/);expect(f.executor.apply).not.toHaveBeenCalled();expect(f.executor.status).toHaveBeenCalledOnce();
 });
 it('preserves exact completion reconciliation and never retries a failed mutation',async()=>{
  const f=fixture();f.executor.apply.mockRejectedValue(new Error('lost response'));await expect(executePortalLicenseJob(input,f,now)).resolves.toMatchObject({status:'completed-after-reconciliation'});expect(f.executor.apply).toHaveBeenCalledOnce();
 });
});
