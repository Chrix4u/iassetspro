import {brokerOutboxRoot,readBrokerFile,pendingOwnerDeliveries,readOwnerDelivery} from '../src/lib/vendor-owner-broker-files';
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
 const [root,id,requestedId,requestedMode,requestedFingerprint,...extra]=process.argv.slice(2);
 const dispatch=requestedId==='--dispatch-broker-next'&&requestedMode===undefined&&requestedFingerprint===undefined;
 let requestId=requestedId,mode=requestedMode,fingerprint=requestedFingerprint;
 if(process.getuid?.()!==0||!root||!id||!/^[A-Za-z0-9_-]{1,63}$/.test(id)||extra.length||!dispatch&&(!requestId||!/^[a-f0-9]{64}$/.test(requestId)||!(mode==='--check'&&!fingerprint||mode==='--apply'&&/^[a-f0-9]{64}$/.test(fingerprint??''))))throw new Error('Explicit private owner worker invocation required');
 privateDirectory(root);
 const json=(name:string,max:number)=>JSON.parse(privateRead(join(root,name),max).toString('utf8')) as unknown;
 await withDeploymentLock(async()=>{
  const config=json('owner-execution-policy.json',8192) as {version?:unknown;operatorRelease?:unknown;executionUser?:unknown;brokerUid?:unknown};
  if(!config||!(dispatch?Object.keys(config).length===4&&config.version===2&&typeof config.brokerUid==='number':Object.keys(config).length===3&&config.version===1)||typeof config.operatorRelease!=='string'||!/^[a-f0-9]{40}$/.test(config.operatorRelease)||typeof config.executionUser!=='string')throw new Error('Exact commissioned owner execution policy required');
  verifiedOperatorRelease(config.operatorRelease);
  const customers=parseVendorRegistry(json('registry.json',262144)),customer=customers.find(c=>c.id===id),target=parseInspectionEndpoints(json('inspection-endpoints.json',262144),customers).get(id);
  if(!customer||!target)throw new Error('Registered installation required');
  const receiptRoot='/var/lib/iassetspro-vendor-console/requests',uid=Number(command('/usr/bin/id',['-u','iassetspro-vendor']));
  const attempts=createExecutionAttempts(join(root,'execution-attempts'));
  let brokerUid=0,brokerGid=0;
  if(dispatch){
   brokerUid=Number(command('/usr/bin/id',['-u','iassetspro-owner-broker']));brokerGid=Number(command('/usr/bin/id',['-g','iassetspro-owner-broker']));
   if(!Number.isSafeInteger(brokerUid)||brokerUid<=0||brokerUid!==config.brokerUid||!Number.isSafeInteger(brokerGid)||brokerGid<=0)throw new Error('Reviewed independent broker identity required');
   const pending=pendingOwnerDeliveries(brokerOutboxRoot,brokerUid,id).find(x=>!attempts.has(x.receipt.id));
   if(!pending){console.log(JSON.stringify({status:'no_pending_owner_authorizations',customerId:id}));return;}
   requestId=pending.receipt.id;fingerprint=pending.fingerprint;mode='--apply';
  }
  if(!requestId)throw new Error('Exact receipt required');
  const exactId=requestId;
  const readDelivery=()=>readOwnerDelivery(brokerOutboxRoot,brokerUid,exactId,fingerprint!);
  const delivery=dispatch?readDelivery():undefined;

  const receipt=readProtectedReceipt(receiptRoot,uid,requestId);
  // The independently authenticated broker deposits an exact signed envelope
  // and its corresponding reviewed artifact in separately controlled storage.
  if(delivery&&JSON.stringify(delivery.receipt)!==JSON.stringify(receipt))throw new Error('Broker receipt differs from saved request');
  const review=delivery?delivery.review:json(requestId+'.owner-review.json',262144),envelope=delivery?delivery.envelope:json(requestId+'.owner-authorization.json',65536);
  const currentPolicy=()=>parseOwnerAuthorizationPolicy(dispatch?JSON.parse(readBrokerFile('/etc/iassetspro-owner-broker','policy.json',0,0o750,0o640,262144,brokerGid).toString('utf8')):json('owner-authorization-policy.json',262144));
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
  const url=verifyPreviewConnection(process.env.DATABASE_URL??'',target,config.executionUser);
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1,connectionTimeoutMillis:5000})});
  const names={database:'database.dump',storage:'storage.tar',configuration:'configuration.tar',runtime:'runtime.tar.gz'};
  const assertFence=async()=>{
   assertRelease();validateDispatchWindow(json('dispatch-window.json',8192),id,a.release);
   if(JSON.stringify(readProtectedReceipt(receiptRoot,uid,exactId))!==JSON.stringify(receipt)||(dispatch?JSON.stringify(readDelivery())!==JSON.stringify(delivery):JSON.stringify(json(exactId+'.owner-review.json',262144))!==JSON.stringify(review)||JSON.stringify(json(exactId+'.owner-authorization.json',65536))!==JSON.stringify(envelope)))throw new Error('Reviewed owner transaction changed');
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
