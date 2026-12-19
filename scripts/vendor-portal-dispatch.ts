/** One registration, one dispatch scope. No credentials come from a request.
 * Service invocation is serialized with customer deployments and backups. */
import {execFileSync} from 'node:child_process';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {command,withDeploymentLock,DeploymentLockBusyError} from './customer-commissioning-inputs';
import {portalConfiguration} from '../src/lib/vendor-portal-config';
import {portalOutboxRoot,verifyPortalOwnerAuthorization} from '../src/lib/vendor-integrated-owner';
import {withExecutorLifecycle} from '../src/lib/vendor-executor-lifecycle';
import {executorWindow} from './vendor-portal-executor-window';
import {ownerDeliveries} from '../src/lib/vendor-owner-broker-files';
import {dispatchPortalLicense} from '../src/lib/vendor-portal-dispatch';
import {ownerExecutionDependencies} from '../src/lib/vendor-owner-execution';
import {verifyPreviewConnection} from '../src/lib/vendor-owner-preview-publication';
import {createPortalRetryStore,portalRetryRoot} from '../src/lib/vendor-portal-retry';
import {createExecutionAttempts} from '../src/lib/vendor-execution-attempts';

// Reuse the daily verifier inside the already held deployment lock. Its
// standalone command also takes this lock and would deadlock here.
async function checkBackup(){
 const code=[
 "import sys, datetime as dt",
 "sys.path.insert(0,'/opt/iassetspro-gtp-backup')",
 "import capture, verify",
 "now=dt.datetime.now(dt.timezone.utc)",
 "r=verify.verify_record(verify.select_latest(capture.ROOT),now,verify.decode)",
 "if r['status']!='local_archive_decode_verified' or r['customerId']!='gtp' or r['releaseSha']!=capture.release() or verify.timestamp(r['capturedAt'])>now: raise RuntimeError('Current local backup required')"
 ].join('\n');
 execFileSync('/usr/bin/python3',['-I','-B','-c',code],{env:{PATH:'/usr/bin:/bin',NODE_ENV:'production'},stdio:'ignore',timeout:130000});
}
async function main(){
 const mode=process.argv[2];
 if(process.getuid?.()!==0||process.argv.length!==3||(mode!=='--check'&&mode!=='--dispatch'))throw Error('Explicit service mode required');
 const uid=Number(command('/usr/bin/id',['-u','iassetspro-portal-auth']));
 await withDeploymentLock(async()=>{
  const cfg=portalConfiguration(uid,Number(command('/usr/bin/id',['-u','iassetspro-vendor']))),{customer,target}=cfg;
  const attempts=createExecutionAttempts('/var/lib/iassetspro-vendor-worker/gtp/execution-attempts');
  const deliveries=ownerDeliveries(portalOutboxRoot,uid,customer.id);
  const now=new Date();
  if(mode==='--dispatch'){
   const retry=createPortalRetryStore(portalRetryRoot);
   for(const job of deliveries){
    if(Date.parse(job.payload.expiresAt)>now.getTime()||attempts.has(job.receipt.id)||retry.allows(job,now))continue;
    try{
     const receipt=cfg.receipt(job.receipt.id);
     if(JSON.stringify(receipt)!==JSON.stringify(job.receipt))throw Error('Receipt changed');
     // Verify historical authenticity at issuance; this is NOT execution authorization.
     verifyPortalOwnerAuthorization(job.envelope,cfg.current().policy,receipt,job.review,customer,target,new Date(job.payload.issuedAt));
     retry.mark(job,()=>attempts.has(job.receipt.id),now);
     console.log(JSON.stringify({status:'expired-unclaimed',customerId:customer.id,requestId:job.receipt.id}));
    }catch{console.error(JSON.stringify({status:'review-required',customerId:customer.id,requestId:job.receipt.id}));process.exitCode=1;}
   }
  }
  const jobs=deliveries.filter(j=>Date.parse(j.payload.issuedAt)<=now.getTime()&&Date.parse(j.payload.expiresAt)>now.getTime()&&!attempts.has(j.receipt.id));
  // Reject unverified envelopes before opening the restricted DB role.
  const eligible=mode==='--check'?jobs:jobs.filter(job=>{
   try{
    const receipt=cfg.receipt(job.receipt.id);
    if(JSON.stringify(receipt)!==JSON.stringify(job.receipt))throw Error('Receipt changed');
    verifyPortalOwnerAuthorization(job.envelope,cfg.current().policy,receipt,job.review,customer,target);
    return true;
   }catch{
    console.error(JSON.stringify({status:'review-required',customerId:customer.id,requestId:job.receipt.id}));
    process.exitCode=1;return false;
   }
  });
  if(mode==='--dispatch'&&!eligible.length){console.log(JSON.stringify({status:'no-eligible-authorizations'}));return;}
  const user='iassetspro_gtp_license_executor';
  const connectionString=verifyPreviewConnection(process.env.DATABASE_URL??'',target,user);
  await withExecutorLifecycle(executorWindow(),async()=>{
  const db=new PrismaClient({adapter:new PrismaPg({connectionString,connectionTimeoutMillis:5000,max:1})});
  try{
   const [role]=await db.$queryRaw<{ok:boolean}[]>`SELECT current_database()=${customer.database} AND current_user=${user} AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid) AS ok FROM pg_roles r WHERE rolname=current_user`;
   if(!role?.ok)throw Error('Restricted executor required');
   if(mode==='--check'){await checkBackup();console.log(JSON.stringify({status:'checked',pending:jobs.length}));return;}
   for(const job of eligible){
    const receipt=()=>cfg.receipt(job.receipt.id);
    try{
     const status=await dispatchPortalLicense(job,{customer,target,receipt,policy:()=>cfg.current().policy,
      executor:ownerExecutionDependencies(db,customer),checkBackup,claimed:()=>attempts.has(job.receipt.id),claim:a=>attempts.claimOwner(a)});
     console.log(JSON.stringify({status,customerId:customer.id,requestId:job.receipt.id}));
    }catch{console.error(JSON.stringify({status:'review-required',customerId:customer.id,requestId:job.receipt.id}));process.exitCode=1;}
   }
  }finally{await db.$disconnect();}
  });
 });
}
main().catch(error=>{if(process.argv[2]==='--dispatch'&&error instanceof DeploymentLockBusyError){console.log(JSON.stringify({status:'deferred-deployment-lock'}));return;}console.error('Portal dispatch unavailable. Check credentials, installation, backup and deployment lock.');process.exitCode=1;});
