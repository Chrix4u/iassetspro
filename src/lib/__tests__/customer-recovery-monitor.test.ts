import {describe,it,expect,vi} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {hashPrivateBackup} from '../customer-backup';
import {prepareCustomerInstallation} from '../customer-installation-plan';
import {parseRecoveryManifest,recoveryKinds,recoveryManifestDigest} from '../customer-recovery-evidence';
import {parseRecoveryMonitorPolicy,inspectRecoveryReadiness} from '../customer-recovery-monitor';
const plan=prepareCustomerInstallation({version:1,customerId:'fixture',hostname:'fixture.example.test',environment:'staging',release:'a'.repeat(40),databasePort:5432,appPort:3101,redisPort:6401,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[5432],reservedPaths:[],serviceNames:[],osAccounts:[]});
const now=new Date('2026-12-10T10:00:00.000Z'),policy=parseRecoveryMonitorPolicy({version:1,maxBackupAgeHours:24,maxRestoreAgeHours:72});
const m={version:1,customerId:'fixture',database:plan.allocation.bootstrap.database,release:plan.allocation.release,planDigest:plan.digest,capturedAt:'2026-12-10T08:00:00.000Z',artifacts:recoveryKinds.map(kind=>({kind,sha256:'b'.repeat(64),bytes:100}))};
function receipt(manifest=m){return {version:1,status:'restore_verified',manifest,manifestDigest:recoveryManifestDigest(parseRecoveryManifest(manifest,plan)),restoredAt:'2026-12-10T09:00:00.000Z',restoreDatabase:'iassetspro_restore_fixture',restoreHostId:'restore-host',sourceHostId:'source-host',checks:{databaseRestored:true,databaseIntegrity:true,storageRestored:true,configurationRestored:true,runtimeVerified:true,applicationSmokePassed:true,offHostCopyVerified:true},reviewedBy:'fixture-reviewer',reference:'fixture-acceptance'};}
const hash=async()=>({sha256:'b'.repeat(64),bytes:100});
describe('scheduled recovery readiness',()=>{
 it('reports matching current evidence and verifies all four artifacts',async()=>{const inspect=vi.fn(hash),r=await inspectRecoveryReadiness(plan,policy,()=>m,()=>receipt(),inspect,now);expect(r).toMatchObject({status:'evidence_current',backup:'passed',restore:'passed',integrity:'passed',restoreAttestation:'operator_supplied'});expect(inspect).toHaveBeenCalledTimes(4);expect(r).not.toHaveProperty('reviewedBy');});
 it('allows recent prior restore evidence independently of the latest verified backup',async()=>{const old={...m,capturedAt:'2026-12-08T10:00:00.000Z'};expect(await inspectRecoveryReadiness(plan,policy,()=>m,()=>receipt(old),hash,now)).toMatchObject({status:'evidence_current',backup:'passed',restore:'passed'});});
 it('reports stale backup separately from a recent restoration attestation',async()=>{const old={...m,capturedAt:'2026-12-09T08:00:00.000Z'};expect(await inspectRecoveryReadiness(plan,policy,()=>old,()=>receipt(old),hash,now)).toMatchObject({status:'attention_required',backup:'stale',restore:'passed'});});
 it('rejects stale restore, missing receipt, tampered artifacts and future capture',async()=>{const old={...m,capturedAt:'2026-12-06T10:00:00.000Z'};expect(await inspectRecoveryReadiness(plan,policy,()=>m,()=>receipt(old),hash,now)).toMatchObject({status:'attention_required',restore:'stale'});expect(await inspectRecoveryReadiness(plan,policy,()=>m,()=>{throw Error('missing');},hash,now)).toMatchObject({status:'attention_required',restore:'missing_or_invalid'});expect(await inspectRecoveryReadiness(plan,policy,()=>m,()=>receipt(),async()=>({sha256:'c'.repeat(64),bytes:100}),now)).toMatchObject({status:'attention_required',integrity:'mismatch'});expect(await inspectRecoveryReadiness(plan,policy,()=>({...m,capturedAt:'2026-12-11T00:00:00.000Z'}),()=>receipt(),hash,now)).toMatchObject({status:'attention_required',backup:'missing_or_invalid',integrity:'not_checked'});});
 it('refuses newer restore source or different backup identity at the same capture time',async()=>{for(const manifest of [{...m,capturedAt:'2026-12-10T08:30:00.000Z'},{...m,artifacts:m.artifacts.map(x=>({...x,sha256:'c'.repeat(64)}))}])expect(await inspectRecoveryReadiness(plan,policy,()=>m,()=>receipt(manifest),hash,now)).toMatchObject({status:'attention_required',restore:'mismatch'});});
 it('rejects invalid freshness settings',()=>{for(const p of [{...policy,maxBackupAgeHours:0},{...policy,maxRestoreAgeHours:169},{...policy,maxRestoreAgeHours:1},{...policy,extra:true}])expect(()=>parseRecoveryMonitorPolicy(p)).toThrow();});
 it('checks actual private fixture artifacts and detects a changed file',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'ia-recovery-monitor-fixture-'));
  try{
   const artifacts=await Promise.all(recoveryKinds.map(async kind=>{const file=join(dir,kind);writeFileSync(file,'disposable-'+kind,{mode:0o600});return {kind,...await hashPrivateBackup(file,process.getuid!())};}));
   const manifest={...m,artifacts},inspect=(a:typeof artifacts[number])=>hashPrivateBackup(join(dir,a.kind),process.getuid!());
   expect(await inspectRecoveryReadiness(plan,policy,()=>manifest,()=>receipt(manifest),inspect,now)).toMatchObject({status:'evidence_current',integrity:'passed'});
   writeFileSync(join(dir,'storage'),'changed');
   expect(await inspectRecoveryReadiness(plan,policy,()=>manifest,()=>receipt(manifest),inspect,now)).toMatchObject({status:'attention_required',integrity:'mismatch'});
  }finally{rmSync(dir,{recursive:true,force:true});}
 });

});
