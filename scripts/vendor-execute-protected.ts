/** Separate, explicitly invoked operator worker. No web route, automatic retry,
 * new credentials, or implicit approval. Check and apply use the same guard.
 */
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {validateDispatchWindow} from '../src/lib/vendor-dispatch-window';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {parseInspectionEndpoints} from '../src/lib/vendor-inspection-target';
import {parseApprovalHandoff} from '../src/lib/vendor-approval-handoff';
import {readProtectedInboxHandoff} from '../src/lib/vendor-protected-inbox';
import {createExecutionQueue,type ExecutionJob} from '../src/lib/vendor-execution-queue';
import {createExecutionAttempts} from '../src/lib/vendor-execution-attempts';
import {parseApprovalAuthorities} from '../src/lib/vendor-license-approval';
import {executePortalLicenseJob} from '../src/lib/vendor-portal-execution';
import {reviewedReceiptDependencies} from '../src/lib/vendor-receipt-execution';
import {hashPrivateBackup} from '../src/lib/customer-backup';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {command,privateDirectory,privateRead,withDeploymentLock,verifiedOperatorRelease} from './customer-commissioning-inputs';

async function main(){
 const [root,id,requestedId,requestedMode,requestedFingerprint,...extra]=process.argv.slice(2);
 const dispatch=requestedId==='--dispatch-next'&&requestedMode===undefined&&requestedFingerprint===undefined;
 let requestId=requestedId,mode=requestedMode,fingerprint=requestedFingerprint;
 if(process.getuid?.()!==0||!root||!id||!/^[-a-zA-Z0-9_]{1,63}$/.test(id)||extra.length||!dispatch&&(!requestId||!/^[a-f0-9]{64}$/.test(requestId)||
  !(mode==='--check'&&!fingerprint||['--apply','--check-inbox','--apply-inbox'].includes(mode??'')&&/^[a-f0-9]{64}$/.test(fingerprint??''))))throw new Error('Explicit private operator invocation required');
 privateDirectory(root);
 const json=(name:string,max:number)=>JSON.parse(privateRead(join(root,name),max).toString('utf8')) as unknown;
 // Reviewed operator revision is supplied from root-private policy, not the receipt.
 const policy=json('protected-execution-policy.json',8192) as {version?:unknown;operatorRelease?:unknown;inboxPath?:unknown;inboxUid?:unknown;queuePath?:unknown};
 const inbox=dispatch||mode==='--check-inbox'||mode==='--apply-inbox';
 if(!policy||typeof policy.operatorRelease!=='string'||!/^[a-f0-9]{40}$/.test(policy.operatorRelease)||
  !(dispatch?policy.version===3&&Object.keys(policy).length===5&&typeof policy.inboxPath==='string'&&typeof policy.inboxUid==='number'&&typeof policy.queuePath==='string':inbox?policy.version===2&&Object.keys(policy).length===4&&typeof policy.inboxPath==='string'&&typeof policy.inboxUid==='number':policy.version===1&&Object.keys(policy).length===2))throw new Error('Reviewed worker policy required');
 verifiedOperatorRelease(policy.operatorRelease);
 const customers=parseVendorRegistry(json('registry.json',262144));
 const customer=customers.find(c=>c.id===id),endpoint=parseInspectionEndpoints(json('inspection-endpoints.json',262144),customers).get(id);
 if(!customer||!endpoint)throw new Error('Registered installation required');
 const queue=dispatch?createExecutionQueue(policy.queuePath as string,policy.inboxUid as number):undefined;
 const attempts=dispatch?createExecutionAttempts(join(root,'execution-attempts')):undefined;
 let job:ExecutionJob|undefined;
 if(queue&&attempts){
  const now=new Date().toISOString();
  job=queue.jobs().find(j=>j.customerId===id&&j.queuedAt<=now&&j.expiresAt>now&&!attempts.has(j.requestId));
  if(!job){console.log(JSON.stringify({status:'no_pending_approved_jobs',customerId:id}));return;}
  requestId=job.requestId;fingerprint=job.fingerprint;mode='--apply-inbox';
 }
 if(!requestId)throw new Error('Exact request required');
 const assertQueued=()=>{
  if(job&&(!queue||!attempts||attempts.has(job.requestId)||JSON.stringify(queue.get(job.requestId,job.fingerprint))!==JSON.stringify(job)||job.expiresAt<=new Date().toISOString()))throw new Error('Queued job changed, expired or already claimed');
 };

 const exactRequestId=requestId;
 const readHandoff=()=>inbox?readProtectedInboxHandoff(policy.inboxPath as string,policy.inboxUid as number,exactRequestId,fingerprint!):parseApprovalHandoff(json(exactRequestId+'.handoff.json',196608));
 const handoff=readHandoff();
 if(handoff.receipt.id!==requestId||job&&(job.requestedBy!==handoff.receipt.draft.requestedBy||job.fingerprint!==handoff.fingerprint||job.expiresAt!==handoff.expiresAt||job.queuedAt<handoff.submittedAt))throw new Error('Receipt or queued approval identity mismatch');
 const result=await executePortalLicenseJob({handoff,customer,target:endpoint,mode:mode==='--apply'||mode==='--apply-inbox'?'--apply':'--check',approvedFingerprint:mode==='--apply'||mode==='--apply-inbox'?fingerprint:undefined},{
  withGuard:async (_,run)=>withDeploymentLock(async()=>{
   // Re-read trusted configuration inside the deployment lock; refuse drift.
   assertQueued();
   if(JSON.stringify(readHandoff())!==JSON.stringify(handoff))throw new Error('Handoff changed before execution');
   const registered=parseVendorRegistry(json('registry.json',262144));
   const current=registered.find(c=>c.id===id),target=parseInspectionEndpoints(json('inspection-endpoints.json',262144),registered).get(id);
   if(JSON.stringify(current)!==JSON.stringify(customer)||JSON.stringify(target)!==JSON.stringify(endpoint))throw new Error('Registry changed');
   const plan=prepareCustomerInstallation(json('installation.json',8192),json('allocation-inventory.json',4194304));
   const a=plan.allocation;
   if(a.customerId!==id||a.hostname!==customer.hostname||a.environment!==customer.environment||a.bootstrap.database!==customer.database||
    a.bootstrap.host!==endpoint.host||a.bootstrap.port!==endpoint.port)throw new Error('Reviewed installation target mismatch');
   const releaseRoot=join(a.app.runtimeRoot,'releases',a.release),currentLink=join(a.app.runtimeRoot,'current');
   const assertRelease=()=>{
    const s=lstatSync(releaseRoot);
    if(!s.isDirectory()||s.uid!==0||(s.mode&0o022)!==0||realpathSync(releaseRoot)!==releaseRoot||
     realpathSync(currentLink)!==releaseRoot)throw new Error('Reviewed release not installed');
    const fd=openSync(join(releaseRoot,'RELEASE_SHA'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{const marker=fstatSync(fd);if(!marker.isFile()||marker.uid!==0||(marker.mode&0o022)!==0||marker.nlink!==1||marker.size>128||readFileSync(fd,'utf8').trim()!==a.release)throw new Error('Invalid installed release marker');}finally{closeSync(fd);}
   };
   assertRelease();
   const assertWindow=()=>{if(dispatch)validateDispatchWindow(json('dispatch-window.json',8192),id,a.release);};
   assertWindow();
   const recoveryRoot=join(root,'recovery-artifacts');privateDirectory(recoveryRoot);
   const recoveryEvidence=json('recovery-evidence.json',1048576);
   const authorities=parseApprovalAuthorities(json('approval-authorities.json',262144));
   const url=process.env.DATABASE_URL;
   if(!url)throw new Error('Existing separately authorized connection required');
   const u=new URL(url);
   if(!['postgresql:','postgres:'].includes(u.protocol)||u.hostname!==endpoint.host||Number(u.port||5432)!==endpoint.port||
    decodeURIComponent(u.pathname.slice(1))!==endpoint.database||!u.username||!u.password||u.hash||
    [...u.searchParams.keys()].some(k=>!['schema','sslmode','sslrootcert'].includes(k)||u.searchParams.getAll(k).length!==1)||
    u.searchParams.has('schema')&&u.searchParams.get('schema')!=='public')throw new Error('Registered database endpoint required');
   if(endpoint.host!=='127.0.0.1'&&endpoint.host!=='localhost'&&u.searchParams.get('sslmode')!=='verify-full')throw new Error('Remote execution requires verified TLS');
   // The exclusive-session preflight must not count extra idle sessions from this worker's own pool.
   const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1,connectionTimeoutMillis:5000})});
   const names={database:'database.dump',storage:'storage.tar',configuration:'configuration.tar',runtime:'runtime.tar.gz'};
   try{
    const report=await run({plan,activeRelease:a.release,recoveryEvidence,authorities,
     verifyArtifact:artifact=>hashPrivateBackup(join(recoveryRoot,names[artifact.kind])),
     assertDrained:async()=>{
      assertRelease();assertWindow();
      // This entry point never stops services. Require an independently
      // established maintenance window and an exclusive database target.
      if(command('/usr/bin/systemctl',['show','--property=ActiveState','--value',a.app.service])!=='inactive'||
       command('/usr/bin/systemctl',['show','--property=ActiveState','--value',a.redis.service])!=='inactive')throw new Error('Customer services are not drained');
      const sessions=await db.$queryRaw<{sessions:number}[]>`SELECT count(*)::int AS sessions FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()`;
      if(sessions.length!==1||sessions[0].sessions!==0)throw new Error('Exclusive database session required');
      assertWindow();
      if(job&&attempts){assertQueued();attempts.claim(job);}
     },
     executor:reviewedReceiptDependencies(db,customer)
    });
    if(job&&attempts&&!attempts.has(job.requestId)){assertQueued();attempts.claim(job);}
    return report;
   }finally{await db.$disconnect();}
  })
 });
 console.log(JSON.stringify(result,null,2));
}
main().catch(()=>{console.error('Protected execution refused or outcome unconfirmed. Inspect private evidence and reconcile before retry.');process.exitCode=1;});
