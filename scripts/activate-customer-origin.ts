import {parseRecoveryEvidence} from '../src/lib/customer-recovery-evidence';
/** Explicit new customer origin activation on the reviewed Webuzo nginx layout. */
import {spawnSync} from 'node:child_process';
import {closeSync,constants,fstatSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync,linkSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {loadCommissioningInputs,privateDirectory,privateRead,withDeploymentLock,command,commandEnv} from './customer-commissioning-inputs';
import {reviewRuntimeInstallation} from '../src/lib/customer-runtime-installation';
import {reviewCustomerStartup} from '../src/lib/customer-startup';
import {parseFirstAdminIdentity} from '../src/lib/customer-first-admin';
import {inspectOriginCertificate,renderCustomerOrigin,reviewCustomerOrigin} from '../src/lib/customer-origin';
import {parseProxySnapshot,proxySnapshotDigest,activateCustomerOrigin,type OriginActivationOperations} from '../src/lib/customer-origin-activation';
import {hostReservationProbe} from '../src/lib/customer-host-reservation';
import {verifyOriginHttps} from '../src/lib/customer-cloudflare-publication';
const config='/usr/local/apps/nginx/etc/nginx.conf',directory='/usr/local/apps/nginx/etc/conf.d',binary='/usr/sbin/nginx',pidFile='/run/nginx.pid';
function rootFile(path:string,max:number){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||(s.mode&0o022)!==0||s.nlink!==1||s.size>max)throw new Error('Trusted root file required');return readFileSync(fd);}finally{closeSync(fd);}
}
function masterIdentity(){
 const text=rootFile(pidFile,64).toString().trim();
 if(!/^[1-9][0-9]{1,9}$/.test(text))throw new Error('Reviewed nginx master unavailable');
 const pid=Number(text);
 if(realpathSync('/proc/'+pid+'/exe')!==realpathSync(binary)||lstatSync('/proc/'+pid).uid!==0||!readFileSync('/proc/'+pid+'/cmdline','utf8').startsWith('nginx: master process'))throw new Error('Unexpected nginx master identity');
 const stat=readFileSync('/proc/'+pid+'/stat','utf8');
 return {pid,start:stat.slice(stat.lastIndexOf(')')+2).split(' ')[19]};
}
function snapshot(){
 if(hostReservationProbe.path(directory)!=='present'||hostReservationProbe.path(dirname(config))!=='present')throw new Error('Unexpected nginx installation layout');
 rootFile(config,1048576);
 const r=spawnSync(binary,['-T','-c',config],{env:commandEnv,encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024});
 if(r.error||r.status!==0||/conflicting server name|\[emerg\]|\[alert\]/i.test(r.stderr??''))throw new Error('Effective nginx configuration refused');
 const files=parseProxySnapshot(r.stdout);
 if(!Object.hasOwn(files,config)||!files[config].includes('include '+directory+'/*.conf;')&&!new RegExp('include\\s+'+directory.replaceAll('.','\\.')+'/\\*\\.conf\\s*;').test(files[config]))throw new Error('Reviewed customer include directory not loaded');
 return files;
}
function absent(path:string){try{lstatSync(path);return false;}catch(e){return (e as NodeJS.ErrnoException).code==='ENOENT';}}
function syncDir(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
function exclusive(path:string,data:Buffer|string,mode=0o600){
 const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,mode);
 try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}
 syncDir(dirname(path));
}
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!((mode==='--snapshot'||mode==='--preview')&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private root invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);
  if(mode==='--snapshot'){masterIdentity();console.log(JSON.stringify({status:'proxy_baseline_observed',baselineDigest:proxySnapshotDigest(snapshot())}));return;}
  const {plan,files,json}=loadCommissioningInputs(root),a=plan.allocation;
  const policy=json('runtime-installation-policy.json',8192) as {artifactSha256?:unknown;minimumFreeBytes?:unknown};
  if(!policy||Object.keys(policy).length!==2||typeof policy.artifactSha256!=='string'||typeof policy.minimumFreeBytes!=='number')throw new Error('Reviewed runtime policy required');
  const installation=reviewRuntimeInstallation(plan,files,policy.artifactSha256,policy.minimumFreeBytes);
  const startup=reviewCustomerStartup(plan,installation.installationDigest,parseFirstAdminIdentity(json('first-admin-identity.json',8192)));
  const receipt=json('startup-receipt.json',16384) as Record<string,unknown>;
  if(receipt.status!=='loopback_runtime_started'||typeof receipt.administratorId!=='string'||!receipt.administratorId||Object.entries(startup).some(([k,v])=>JSON.stringify(receipt[k])!==JSON.stringify(v)))throw new Error('Matching startup receipt required');
  const activation=json('origin-activation-policy.json',8192) as {baselineDigest?:unknown;recoveryEvidenceDigest?:unknown};
  if(!activation||Object.keys(activation).length!==2||typeof activation.baselineDigest!=='string'||typeof activation.recoveryEvidenceDigest!=='string'||! /^[a-f0-9]{64}$/.test(activation.recoveryEvidenceDigest))throw new Error('Reviewed activation policy required');
  const {createHash}=await import('node:crypto');
  const recovery=privateRead(join(root,'recovery-evidence.json'),1048576);
  parseRecoveryEvidence(JSON.parse(recovery.toString('utf8')),plan);
  if(createHash('sha256').update(recovery).digest('hex')!==activation.recoveryEvidenceDigest)throw new Error('Reviewed recovery evidence differs');
  const certPath=join(root,'origin-fullchain.pem'),keyPath=join(root,'origin-privkey.pem');
  const cert=privateRead(certPath,65536),key=privateRead(keyPath,32768);
  const evidence=inspectOriginCertificate(a.hostname,cert,key),review=reviewCustomerOrigin(plan,startup.startupDigest,evidence),t=renderCustomerOrigin(plan);
  const stage=join(root,'origin-stage');privateDirectory(stage);
  const staged=JSON.parse(privateRead(join(stage,'origin-receipt.json'),16384).toString()) as Record<string,unknown>;
  if(staged.status!=='origin_template_staged'||Object.entries(review).some(([k,v])=>JSON.stringify(staged[k])!==JSON.stringify(v))||privateRead(join(stage,t.vhostName),65536).toString()!==t.config||privateRead(join(stage,'proxy.inc'),65536).toString()!==t.proxy)throw new Error('Exact staged origin required');
  const tlsDir=dirname(t.keyPath),vhost=join(directory,t.vhostName),pending=vhost+'.pending',quarantine=vhost+'.quarantined';
  const master=masterIdentity();
  const sameMaster=()=>{if(JSON.stringify(masterIdentity())!==JSON.stringify(master))throw new Error('Nginx master changed during review');};
  const validateLocal=async()=>{
   const read=async(path:string)=>{const r=await fetch('http://127.0.0.1:'+a.app.port+path,{redirect:'error',signal:AbortSignal.timeout(5000)});if(!r.ok)throw new Error('Loopback runtime unavailable');return await r.json();};
   const h=await read('/api/health'),s=await read('/api/setup/first-admin');
   if(h.status!=='healthy'||h.installationId!==a.customerId||h.buildVersion!==a.release||h.checks?.database?.status!=='healthy'||h.checks?.cache?.status!=='healthy'||h.checks?.redis?.status!=='healthy'||s.success!==true||s.data?.setupRequired!==false||s.data?.constantsReady!==true)throw new Error('Reviewed customer runtime unavailable');
  };
  let published=false;
  const ops:OriginActivationOperations={
   async snapshot(){sameMaster();return snapshot();},
   async verifyInputs(){
    if(hostReservationProbe.path(a.storage.configRoot)!=='present'||![tlsDir,vhost,pending,quarantine].every(absent))throw new Error('Origin destination already occupied or unsafe');
    command('/usr/bin/openssl',['verify','-purpose','sslserver','-verify_hostname',a.hostname,'-untrusted',certPath,certPath]);
    await validateLocal();
   },
   async prepareFiles(){
    mkdirSync(tlsDir,{mode:0o700});
    exclusive(t.certificatePath,cert);exclusive(t.keyPath,key);exclusive(t.includePath,t.proxy);
    exclusive(pending,t.config,0o644);syncDir(a.storage.configRoot);
   },
   async publishConfig(){linkSync(pending,vhost);published=true;syncDir(directory);},
   async quarantineConfig(){
    if(!published){if(!absent(vhost))throw new Error('Unexpected candidate ownership');return;}
    const a=lstatSync(vhost),b=lstatSync(pending);
    if(a.dev!==b.dev||a.ino!==b.ino||a.uid!==0||!a.isFile()||readFileSync(vhost,'utf8')!==t.config)throw new Error('Candidate ownership uncertain');
    linkSync(vhost,quarantine);unlinkSync(vhost);syncDir(directory);published=false;
   },
   async reload(){sameMaster();command(binary,['-s','reload','-c',config]);},
   async verifyHttps(){
    for(let i=0;i<10;i++){
     try{
      sameMaster();
      const h=await verifyOriginHttps('127.0.0.1',a.hostname);
      if(h.installationId!==a.customerId||h.buildVersion!==a.release||h.status!=='healthy'||h.database!=='healthy'||h.cache!=='healthy'||h.redis!=='healthy'||!h.firstAdminClosed||!h.constantsReady)throw new Error('Wrong origin');
      return;
     }catch{if(i===9)throw new Error('Origin HTTPS not verified');await delay(1000);}
    }
   },
  };
  const result=await activateCustomerOrigin(plan,review,directory,activation.baselineDigest,activation.recoveryEvidenceDigest,mode as '--preview'|'--apply',ops,digest);
  console.log(JSON.stringify(result,null,2));
 });
}
main().catch(()=>{console.error('Origin activation refused or incomplete. Inspect exact private evidence and shared proxy state; do not retry automatically.');process.exitCode=1;});
