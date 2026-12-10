/** Cold backup capture for an initially commissioned dedicated installation.
 * Refuses a running service. Does not stop anything, restore data, or move plaintext off-host.
 */
import {Client} from 'pg';
import {spawnSync} from 'node:child_process';
import {closeSync,constants,fsyncSync,readFileSync,lstatSync,mkdirSync,openSync,readdirSync,realpathSync,statfsSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadCommissioningInputs,withDeploymentLock,command,commandEnv} from './customer-commissioning-inputs';
import {reviewRuntimeInstallation} from '../src/lib/customer-runtime-installation';
import {verifyBootstrapConnection} from '../src/lib/customer-database-bootstrap';
import {parseListeningPorts} from '../src/lib/customer-host-reservation';
import {reviewColdBackup,buildBackupManifest,hashPrivateBackup} from '../src/lib/customer-backup';
import {parseRecoveryManifest,recoveryManifestDigest,type RecoveryArtifact} from '../src/lib/customer-recovery-evidence';
function assertTree(root:string,owners:Set<number>,device?:number){
 const s=lstatSync(root);
 if(realpathSync(root)!==root||!owners.has(s.uid)||(s.mode&0o022)!==0||device!==undefined&&s.dev!==device||s.isSymbolicLink())throw new Error('Unexpected customer backup path');
 if(s.isDirectory()){for(const name of readdirSync(root))assertTree(join(root,name),owners,s.dev);}
 else if(!s.isFile()||s.nlink!==1)throw new Error('Unexpected customer backup object');
}
function writePrivate(path:string,data:string){const fd=openSync(path,constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW|constants.O_WRONLY,0o600);try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}}
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private operator invocation required');
 await withDeploymentLock(async()=>{
  const {plan,files,json,env}=loadCommissioningInputs(root),a=plan.allocation;
  const policy=json('runtime-installation-policy.json',8192) as {artifactSha256?:unknown;minimumFreeBytes?:unknown};
  if(!policy||Object.keys(policy).length!==2||typeof policy.artifactSha256!=='string'||typeof policy.minimumFreeBytes!=='number')throw new Error('Exact reviewed runtime required');
  const installation=reviewRuntimeInstallation(plan,files,policy.artifactSha256,policy.minimumFreeBytes),review=reviewColdBackup(plan,installation.installationDigest,policy.minimumFreeBytes);
  if(mode==='--apply'&&digest!==review.backupDigest)throw new Error('Exact reviewed backup digest required');
  const output=join(root,'recovery-artifacts');
  try{lstatSync(output);throw new Error('Existing backup directory requires review');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  const assertStopped=()=>{
   for(const unit of review.services)if(command('/usr/bin/systemctl',['show','--property=ActiveState','--value',unit])!=='inactive')throw new Error('Customer services must be stopped by an authorized operator');
   const ports=parseListeningPorts(command('/usr/sbin/ss',['-H','-ltn']));if(ports.has(a.app.port)||ports.has(a.redis.port)||!ports.has(a.bootstrap.port))throw new Error('Unexpected customer listener');
  };
  assertStopped();
  const uids=[a.app.user,a.redis.user].map(n=>Number(command('/usr/bin/id',['-u',n])));
  if(uids.some(n=>!Number.isSafeInteger(n)||n<1)||new Set(uids).size!==2||command('/usr/bin/ps',['-eo','uid=']).split(/\s+/).some(n=>uids.includes(Number(n))))throw new Error('Dedicated service identities must be inactive');
  assertTree(a.storage.dataRoot,new Set([0,...uids]));assertTree(a.storage.configRoot,new Set([0,...uids]));
  for(const f of installation.destinations){const s=lstatSync(f.path);if(realpathSync(f.path)!==f.path||!s.isFile()||s.nlink!==1||(s.mode&0o7777)!==f.mode)throw new Error('Installed configuration metadata differs');const fd=openSync(f.path,constants.O_RDONLY|constants.O_NOFOLLOW);try{if(!files[f.source].equals(readFileSync(fd)))throw new Error('Installed configuration bytes differ');}finally{closeSync(fd);}}
  if(realpathSync(installation.current)!==installation.releaseDir)throw new Error('Reviewed release mismatch');
  const archive=join(root,'iassetspro-release-'+a.release+'.tar.gz'),certified=await hashPrivateBackup(archive);
  if(certified.sha256!==policy.artifactSha256)throw new Error('Certified archive mismatch');
  const free=statfsSync(root,{bigint:true});if(free.bavail*free.bsize<BigInt(review.minimumFreeBytes))throw new Error('Insufficient reviewed free space');
  verifyBootstrapConnection(a.bootstrap,env.DATABASE_URL);
  const url=new URL(env.DATABASE_URL),db=new Client({connectionString:env.DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:10000});
  await db.connect();
  try{
   await db.query('BEGIN READ ONLY');
   const row=(await db.query(`SELECT current_database() AS database,current_user AS owner,pg_get_userbyid(d.datdba) AS "databaseOwner",NOT(r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)) AS restricted,NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) WHERE grantee=0) AS private,(SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()) AS sessions FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()`)).rows[0];
   if(!row||row.database!==a.bootstrap.database||row.owner!==a.bootstrap.owner||row.databaseOwner!==a.bootstrap.owner||row.restricted!==true||row.private!==true||row.sessions!==0)throw new Error('Exclusive dedicated private database required');
   if(mode==='--preview'){console.log(JSON.stringify({...review,status:'cold_backup_review'},null,2));return;}
   mkdirSync(output,{mode:0o700});
   const create=(name:string,program:string,args:string[],childEnv:NodeJS.ProcessEnv=commandEnv)=>{
    const file=join(output,name),fd=openSync(file,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    try{const r=spawnSync(program,args,{env:childEnv,stdio:['ignore',fd,'ignore'],timeout:600000});if(r.error||r.status!==0)throw new Error('Backup capture incomplete');fsyncSync(fd);}finally{closeSync(fd);}
   };
   create('database.dump','/usr/bin/pg_dump',['--format=custom','--no-owner','--no-privileges','--no-password','--host',a.bootstrap.host,'--port',String(a.bootstrap.port),'--username',a.bootstrap.owner,'--dbname',a.bootstrap.database],{...commandEnv,PGPASSWORD:decodeURIComponent(url.password)});
   command('/usr/bin/pg_restore',['--list',join(output,'database.dump')],30000);
   create('storage.tar','/usr/bin/tar',['--format=posix','--one-file-system','--numeric-owner','-C',a.storage.dataRoot,'-cf','-','.']);
   create('configuration.tar','/usr/bin/tar',['--format=posix','--one-file-system','--numeric-owner','-C','/','-cf','-',a.storage.configRoot.slice(1),'etc/systemd/system/'+a.app.service,'etc/systemd/system/'+a.redis.service]);
   create('runtime.tar.gz','/usr/bin/cat',[archive]);
   assertStopped();
   await db.query('SELECT pg_stat_clear_snapshot()');
   const remaining=(await db.query('SELECT count(*)::int AS sessions FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()')).rows[0];if(!remaining||remaining.sessions!==0)throw new Error('Database exclusivity changed');
   const artifacts:RecoveryArtifact[]=[];
   for(const [kind,name] of [['database','database.dump'],['storage','storage.tar'],['configuration','configuration.tar'],['runtime','runtime.tar.gz']] as const)artifacts.push({kind,...await hashPrivateBackup(join(output,name))});
   if(artifacts.find(x=>x.kind==='runtime')?.sha256!==certified.sha256)throw new Error('Runtime copy differs');
   const manifest=parseRecoveryManifest(buildBackupManifest(plan,artifacts,new Date()),plan);
   writePrivate(join(output,'backup-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
   for(const path of [output,root]){const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
   console.log(JSON.stringify({status:'cold_backup_captured_not_restored',customerId:a.customerId,manifestDigest:recoveryManifestDigest(manifest),artifacts:4},null,2));
  }finally{try{await db.query('ROLLBACK');}finally{await db.end();}}
 });
}
main().catch(()=>{console.error('Cold backup refused or incomplete. Preserve private partial evidence; never retry or restore automatically.');process.exitCode=1;});
