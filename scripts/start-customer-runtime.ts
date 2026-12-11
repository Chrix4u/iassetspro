/** New customer startup only after offline first-administrator commissioning. No public routing changes. */
import {lstatSync,readFileSync,realpathSync,readdirSync,statfsSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import Redis from 'ioredis';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../src/lib/create-postgres-adapter';
import {parseFirstAdminIdentity,inspectCommissioningDatabase} from '../src/lib/customer-first-admin';
import {reviewHostAllocation} from '../src/lib/customer-host-allocation';
import {hostReservationProbe,parseListeningPorts} from '../src/lib/customer-host-reservation';
import {executeCustomerStartup,type StartupOperations} from '../src/lib/customer-startup';
import {loadCommissioningInputs,migrationEvidence,verifiedOperatorRelease,withDeploymentLock,command} from './customer-commissioning-inputs';
const ctl=(args:string[],timeout=30000)=>command('/usr/bin/systemctl',args,timeout);
function ids(name:string,group=name){
 const p=command('/usr/bin/getent',['passwd',name]).split(':'),g=command('/usr/bin/getent',['group',group]).split(':');
 const uid=Number(p[2]),gid=Number(g[2]);
 if(p.length!==7||g.length!==4||p[0]!==name||g[0]!==group||!Number.isSafeInteger(uid)||uid<0||!Number.isSafeInteger(gid)||gid<0||((name==='root')!==(uid===0))||((group==='root')!==(gid===0)))throw new Error('Unexpected account identity');
 return {uid,gid,primary:Number(p[3]),home:p[5],shell:p[6],members:g[3]};
}
function props(unit:string){
 const result:Record<string,string>={};
 for(const line of ctl(['show','--property=FragmentPath,DropInPaths,LoadState,ActiveState,MainPID,UnitFileState,User,Group,Names,NeedDaemonReload',unit]).split('\n')){
  const i=line.indexOf('=');if(i<0)throw new Error('Unexpected service state');result[line.slice(0,i)]=line.slice(i+1);
 }
 return result;
}
function checkUnit(unit:string,user:string,loaded:boolean){
 const p=props(unit);
 if(p.ActiveState!=='inactive'||p.MainPID!=='0'||p.DropInPaths||(p.Names!==unit&&!(p.LoadState==='not-found'&&!loaded&&!p.Names))||(p.UnitFileState!=='disabled'&&!(p.LoadState==='not-found'&&!loaded&&!p.UnitFileState)))throw new Error('New dedicated service must be inactive, disabled and without overrides');
 if(loaded&&(p.LoadState!=='loaded'||p.NeedDaemonReload!=='no'||p.FragmentPath!=='/etc/systemd/system/'+unit||p.User!==user||p.Group!==user))throw new Error('Installed unit identity mismatch');
}
function listener(port:number,unit:string){
 const p=props(unit),pid=Number(p.MainPID);
 if(p.ActiveState!=='active'||!Number.isSafeInteger(pid)||pid<=1||p.NeedDaemonReload!=='no'||p.DropInPaths)throw new Error('Customer service is not active as reviewed');
 const lines=command('/usr/sbin/ss',['-H','-ltnp']).split('\n').filter(l=>l.trim().split(/\s+/)[3]?.endsWith(':'+port));
 if(lines.length!==1||lines[0].trim().split(/\s+/)[3]!=='127.0.0.1:'+port||!new RegExp('pid='+pid+'(?:,|\\))').test(lines[0]))throw new Error('Expected dedicated loopback listener not verified');
}
async function retryRead(fn:()=>Promise<void>){
 for(let i=0;i<20;i++){try{await fn();return;}catch{if(i===19)throw new Error('Readiness verification timed out');await delay(1000);}}
}
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private root invocation required');
 await withDeploymentLock(async()=>{
  const {plan,env,files,json}=loadCommissioningInputs(root),a=plan.allocation;
  const migrations=migrationEvidence(verifiedOperatorRelease(a.release));
  const identity=parseFirstAdminIdentity(json('first-admin-identity.json',8192));
  const policy=json('runtime-installation-policy.json',8192) as {artifactSha256?:unknown;minimumFreeBytes?:unknown};
  if(!policy||Object.keys(policy).length!==2||typeof policy.artifactSha256!=='string'||! /^[a-f0-9]{64}$/.test(policy.artifactSha256)||typeof policy.minimumFreeBytes!=='number'||!Number.isSafeInteger(policy.minimumFreeBytes)||policy.minimumFreeBytes<1)throw new Error('Reviewed runtime policy required');
  const sha=policy.artifactSha256,minimum=policy.minimumFreeBytes,host=reviewHostAllocation(plan,minimum);
  const archive=join(root,'iassetspro-release-'+a.release+'.tar.gz'),manifest=archive+'.sha256';
  const privateArchive=(path:string,max:number)=>{const s=lstatSync(path);if(realpathSync(path)!==path||!s.isFile()||s.uid!==0||(s.mode&0o077)!==0||s.nlink!==1||s.size>max)throw new Error('Private reviewed archive required');};
  const ops:StartupOperations={
   async verifyInstalled(review){
    if(![...host.parents,'/etc/systemd/system'].every(p=>hostReservationProbe.path(p)==='present'))throw new Error('Unsafe host parent');
    for(const account of host.accounts){
     const i=ids(account.name),groups=command('/usr/bin/id',['-G',account.name]).split(/\s+/),status=command('/usr/bin/passwd',['-S',account.name]).split(/\s+/);
     if(i.uid<1||i.gid<1||i.primary!==i.gid||i.members||i.home!==account.home||i.shell!==account.shell||groups.length!==1||Number(groups[0])!==i.gid||status[0]!==account.name||!['L','LK'].includes(status[1]))throw new Error('Dedicated account verification failed');
    }
    const app=ids(a.app.user),redis=ids(a.redis.user);if(app.uid===redis.uid||app.gid===redis.gid)throw new Error('Customer identities overlap');
    for(const d of host.directories){const s=lstatSync(d.path),i=ids(d.owner,d.group);if(realpathSync(d.path)!==d.path||!s.isDirectory()||s.uid!==i.uid||s.gid!==i.gid||(s.mode&0o7777)!==d.mode)throw new Error('Allocated directory verification failed');}
    for(const path of [a.app.runtimeRoot+'/releases',a.storage.dataRoot,a.storage.configRoot]){const s=statfsSync(path,{bigint:true});if(s.bavail*s.bsize<BigInt(minimum))throw new Error('Insufficient reviewed capacity');}
    if(readdirSync(a.app.runtimeRoot+'/releases').join(',')!==a.release||!lstatSync(review.current).isSymbolicLink()||realpathSync(review.current)!==review.releaseDir)throw new Error('Initial release identity mismatch');
    for(const f of review.destinations){const s=lstatSync(f.path),i=ids(f.owner,f.group);if(realpathSync(f.path)!==f.path||!s.isFile()||s.nlink!==1||s.size!==files[f.source].length||s.uid!==i.uid||s.gid!==i.gid||(s.mode&0o7777)!==f.mode||!readFileSync(f.path).equals(files[f.source]))throw new Error('Installed configuration differs from reviewed bytes');}
    privateArchive(archive,2*1024**3);privateArchive(manifest,4096);
    const script=fileURLToPath(new URL('verify_installed_customer_runtime.py',import.meta.url));
    if(command('/usr/bin/python3',[script,archive,manifest,a.release,sha,review.releaseDir],240000)!==sha)throw new Error('Installed artifact mismatch');
    command('/usr/bin/systemd-analyze',['verify','/etc/systemd/system/'+a.app.service,'/etc/systemd/system/'+a.redis.service],30000);
   },
   async inspectDatabase(expected){const db=new PrismaClient({adapter:createAdapter(env.DATABASE_URL)});try{return await inspectCommissioningDatabase(db,a.bootstrap,env.DATABASE_URL,migrations,expected);}finally{await db.$disconnect();}},
   async verifyInactive(){
    const ports=parseListeningPorts(command('/usr/sbin/ss',['-H','-ltn']));if(ports.has(a.app.port)||ports.has(a.redis.port)||!ports.has(a.bootstrap.port))throw new Error('Customer listener reservation conflict');
    const running=command('/usr/bin/ps',['-eo','uid=']).split(/\s+/);if([ids(a.app.user),ids(a.redis.user)].some(i=>running.includes(String(i.uid))))throw new Error('Dedicated account already running');
    checkUnit(a.app.service,a.app.user,false);checkUnit(a.redis.service,a.redis.user,false);
   },
   async reloadAndVerifyUnits(){ctl(['daemon-reload']);checkUnit(a.app.service,a.app.user,true);checkUnit(a.redis.service,a.redis.user,true);},
   async start(unit){if(![a.app.service,a.redis.service].includes(unit))throw new Error('Unexpected service');ctl(['start',unit],60000);},
   async verifyRedis(){await retryRead(async()=>{
    listener(a.redis.port,a.redis.service);
    const r=new Redis(env.REDIS_URL,{lazyConnect:true,enableReadyCheck:false,maxRetriesPerRequest:0,retryStrategy:()=>null,connectTimeout:3000,commandTimeout:3000});
    r.on('error',()=>{});
    try{await r.connect();if(await r.ping()!=='PONG')throw new Error('Dedicated Redis not ready');}finally{r.disconnect();}
   });},
   async verifyApplication(){await retryRead(async()=>{
    listener(a.app.port,a.app.service);
    const fetchJson=async(path:string)=>{const r=await fetch('http://127.0.0.1:'+a.app.port+path,{redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)throw new Error('Application readiness unavailable');return await r.json();};
    const health=await fetchJson('/api/health'),setup=await fetchJson('/api/setup/first-admin');
    if(health.status!=='healthy'||health.buildVersion!==a.release||health.installationId!==a.customerId||health.checks?.database?.status!=='healthy'||health.checks?.cache?.status!=='healthy'||health.checks?.redis?.status!=='healthy'||setup.success!==true||setup.data?.setupRequired!==false||setup.data?.constantsReady!==true)throw new Error('Exact release health or closed first-run setup not verified');
   });},
   async stop(unit){if(![a.app.service,a.redis.service].includes(unit))throw new Error('Unexpected service');ctl(['stop',unit],60000);if(props(unit).ActiveState!=='inactive')throw new Error('Stop not verified');},
  };
  console.log(JSON.stringify(await executeCustomerStartup(plan,files,sha,minimum,identity,mode as '--preview'|'--apply',ops,digest),null,2));
 });
}
main().catch(()=>{console.error('Customer startup refused or failed; inspect exact private service and database evidence. Do not retry automatically.');process.exitCode=1;});
