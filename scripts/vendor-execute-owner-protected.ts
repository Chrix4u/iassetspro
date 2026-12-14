/** Explicit separately commissioned owner worker. No password/OTP collection,
 * broker signing, database grants, customer service stops or automatic retry.
 */
import {lstatSync,realpathSync,closeSync,constants,fstatSync,openSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {parseInspectionEndpoints} from '../src/lib/vendor-inspection-target';
import {parseOwnerAuthorizationPolicy} from '../src/lib/vendor-owner-authorization';
import {executeOwnerLicenseJob,ownerExecutionDependencies} from '../src/lib/vendor-owner-execution';
import {assertOwnerDatabaseFence} from '../src/lib/vendor-owner-database-fence';
import {readProtectedReceipt} from '../src/lib/vendor-protected-receipt';
import {validateDispatchWindow} from '../src/lib/vendor-dispatch-window';
import {createExecutionAttempts} from '../src/lib/vendor-execution-attempts';
import {verifyPreviewConnection} from '../src/lib/vendor-owner-preview-publication';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {hashPrivateBackup} from '../src/lib/customer-backup';
import {command,privateDirectory,privateRead,verifiedOperatorRelease,withDeploymentLock} from './customer-commissioning-inputs';
async function main(){
 const [root,id,requestId,mode,fingerprint,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!id||!/^[A-Za-z0-9_-]{1,63}$/.test(id)||!requestId||!/^[a-f0-9]{64}$/.test(requestId)||extra.length||!(mode==='--check'&&!fingerprint||mode==='--apply'&&/^[a-f0-9]{64}$/.test(fingerprint??'')))throw new Error('Explicit private owner worker invocation required');
 privateDirectory(root);
 const json=(name:string,max:number)=>JSON.parse(privateRead(join(root,name),max).toString('utf8')) as unknown;
 await withDeploymentLock(async()=>{
  const config=json('owner-execution-policy.json',8192) as {version?:unknown;operatorRelease?:unknown;executionUser?:unknown};
  if(!config||Object.keys(config).length!==3||config.version!==1||typeof config.operatorRelease!=='string'||!/^[a-f0-9]{40}$/.test(config.operatorRelease)||typeof config.executionUser!=='string')throw new Error('Exact commissioned owner execution policy required');
  verifiedOperatorRelease(config.operatorRelease);
  const customers=parseVendorRegistry(json('registry.json',262144)),customer=customers.find(c=>c.id===id),target=parseInspectionEndpoints(json('inspection-endpoints.json',262144),customers).get(id);
  if(!customer||!target)throw new Error('Registered installation required');
  const receiptRoot='/var/lib/iassetspro-vendor-console/requests',uid=Number(command('/usr/bin/id',['-u','iassetspro-vendor']));
  const receipt=readProtectedReceipt(receiptRoot,uid,requestId);
  // The independently authenticated broker deposits an exact signed envelope
  // and its corresponding reviewed artifact in separately controlled storage.
  const review=json(requestId+'.owner-review.json',262144),envelope=json(requestId+'.owner-authorization.json',65536);
  const currentPolicy=()=>parseOwnerAuthorizationPolicy(json('owner-authorization-policy.json',262144));
  const plan=prepareCustomerInstallation(json('installation.json',8192),json('allocation-inventory.json',4194304)),a=plan.allocation;
  const releaseRoot=join(a.app.runtimeRoot,'releases',a.release),currentLink=join(a.app.runtimeRoot,'current');
  const assertRelease=()=>{
   const s=lstatSync(releaseRoot);
   if(!s.isDirectory()||s.uid!==0||(s.mode&0o022)!==0||realpathSync(releaseRoot)!==releaseRoot||realpathSync(currentLink)!==releaseRoot)throw new Error('Reviewed release not installed');
   const fd=openSync(join(releaseRoot,'RELEASE_SHA'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   try{const f=fstatSync(fd);if(!f.isFile()||f.uid!==0||(f.mode&0o022)!==0||f.nlink!==1||f.size>128||readFileSync(fd,'utf8').trim()!==a.release)throw new Error('Invalid installed release marker');}finally{closeSync(fd);}
  };
  assertRelease();
  const recoveryRoot=join(root,'recovery-artifacts');privateDirectory(recoveryRoot);
  const attempts=createExecutionAttempts(join(root,'execution-attempts'));
  const url=verifyPreviewConnection(process.env.DATABASE_URL??'',target,config.executionUser);
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1,connectionTimeoutMillis:5000})});
  const names={database:'database.dump',storage:'storage.tar',configuration:'configuration.tar',runtime:'runtime.tar.gz'};
  const assertFence=async()=>{
   assertRelease();validateDispatchWindow(json('dispatch-window.json',8192),id,a.release);
   if(JSON.stringify(readProtectedReceipt(receiptRoot,uid,requestId))!==JSON.stringify(receipt)||JSON.stringify(json(requestId+'.owner-review.json',262144))!==JSON.stringify(review)||JSON.stringify(json(requestId+'.owner-authorization.json',65536))!==JSON.stringify(envelope))throw new Error('Reviewed owner transaction changed');
   if(command('/usr/bin/systemctl',['show','--property=ActiveState','--value',a.app.service])!=='inactive'||command('/usr/bin/systemctl',['show','--property=ActiveState','--value',a.redis.service])!=='inactive')throw new Error('Customer services must be drained independently');
   await assertOwnerDatabaseFence(db,customer.database,config.executionUser as string);
  };
  try{
   const report=await executeOwnerLicenseJob({receipt,review,envelope,customer,target,mode:mode as '--check'|'--apply',approvedFingerprint:fingerprint},{
    withGuard:async(_,run)=>run({plan,activeRelease:a.release,recoveryEvidence:json('recovery-evidence.json',1048576),currentPolicy,
     verifyArtifact:artifact=>hashPrivateBackup(join(recoveryRoot,names[artifact.kind])),
     assertFence,claimOnce:async approval=>attempts.claimOwner(approval),executor:ownerExecutionDependencies(db,customer)})
   });
   console.log(JSON.stringify(report,null,2));
  }finally{await db.$disconnect();}
 });
}
main().catch(()=>{console.error('Protected owner execution refused or outcome unconfirmed. Inspect private evidence before retry.');process.exitCode=1;});
