/** Stage a new reviewed origin template only. No live nginx, DNS or certificate changes. */
import {closeSync,constants,fsyncSync,mkdirSync,openSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadCommissioningInputs,privateRead,withDeploymentLock,command} from './customer-commissioning-inputs';
import {reviewRuntimeInstallation} from '../src/lib/customer-runtime-installation';
import {reviewCustomerStartup} from '../src/lib/customer-startup';
import {parseFirstAdminIdentity} from '../src/lib/customer-first-admin';
import {inspectOriginCertificate,renderCustomerOrigin,reviewCustomerOrigin} from '../src/lib/customer-origin';
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='--preview'&&!digest||mode==='--stage'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private root invocation required');
 await withDeploymentLock(async()=>{
  const {plan,files,json}=loadCommissioningInputs(root);
  const policy=json('runtime-installation-policy.json',8192) as {artifactSha256?:unknown;minimumFreeBytes?:unknown};
  if(!policy||Object.keys(policy).length!==2||typeof policy.artifactSha256!=='string'||typeof policy.minimumFreeBytes!=='number')throw new Error('Reviewed runtime policy required');
  const installation=reviewRuntimeInstallation(plan,files,policy.artifactSha256,policy.minimumFreeBytes);
  const startup=reviewCustomerStartup(plan,installation.installationDigest,parseFirstAdminIdentity(json('first-admin-identity.json',8192)));
  const receipt=json('startup-receipt.json',16384) as Record<string,unknown>;
  if(receipt.status!=='loopback_runtime_started'||typeof receipt.administratorId!=='string'||!receipt.administratorId||Object.entries(startup).some(([k,v])=>JSON.stringify(receipt[k])!==JSON.stringify(v)))throw new Error('Matching reviewed startup receipt required');
  const certPath=join(root,'origin-fullchain.pem'),keyPath=join(root,'origin-privkey.pem');
  const certificate=inspectOriginCertificate(plan.allocation.hostname,privateRead(certPath,65536),privateRead(keyPath,32768));
  command('/usr/bin/openssl',['verify','-purpose','sslserver','-verify_hostname',plan.allocation.hostname,'-untrusted',certPath,certPath]);
  const review=reviewCustomerOrigin(plan,startup.startupDigest,certificate);
  if(mode==='--preview'){console.log(JSON.stringify({...review,status:'origin_review'},null,2));return;}
  if(digest!==review.originDigest)throw new Error('Exact reviewed origin digest required');
  const t=renderCustomerOrigin(plan),dest=join(root,'origin-stage');
  mkdirSync(dest,{mode:0o700});
  const result={...review,status:'origin_template_staged'};
  for(const [name,value] of [[t.vhostName,t.config],['proxy.inc',t.proxy],['origin-receipt.json',JSON.stringify(result,null,2)+'\n']]){
   const fd=openSync(join(dest,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{writeFileSync(fd,value);fsyncSync(fd);}finally{closeSync(fd);}
  }
  for(const dir of [dest,root]){const fd=openSync(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
  console.log(JSON.stringify(result,null,2));
 });
}
main().catch(()=>{console.error('Origin preparation refused or incomplete. Inspect private evidence; do not retry automatically.');process.exitCode=1;});
