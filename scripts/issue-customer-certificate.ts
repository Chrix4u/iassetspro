/** Create a new isolated certificate lineage. Never installs or reloads a certificate. */
import {spawnSync} from 'node:child_process';
import {closeSync,constants,fsyncSync,fstatSync,readFileSync,lstatSync,mkdirSync,openSync,realpathSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {X509Certificate} from 'node:crypto';
import {loadCommissioningInputs,privateRead,privateDirectory,withDeploymentLock,command,commandEnv} from './customer-commissioning-inputs';
import {parseCertificateRequest,reviewCertificateRequest,certificateArguments,requireRenewalWindow} from '../src/lib/customer-certificate-request';
import {inspectOriginCertificate} from '../src/lib/customer-origin';
function absent(path:string){try{lstatSync(path);return false;}catch(e){return (e as NodeJS.ErrnoException).code==='ENOENT';}}
function write(path:string,contents:Buffer){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,contents);fsyncSync(fd);}finally{closeSync(fd);}}
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private operator invocation required');
 await withDeploymentLock(async()=>{
  const {plan,json}=loadCommissioningInputs(root),a=plan.allocation;
  const review=reviewCertificateRequest(plan,parseCertificateRequest(json('certificate-policy.json',8192)));
  if(mode==='--apply'&&digest!==review.certificateRequestDigest)throw new Error('Exact reviewed certificate request required');
  const names=['acme-config','acme-work','acme-logs','certificate-candidate'];
  if(!names.every(n=>absent(join(root,n))))throw new Error('Existing issuance lineage requires manual reconciliation; use a fresh reviewed directory');
  const installed=a.storage.configRoot+'/origin-tls/fullchain.pem';
  let previous:null|{fingerprint:string;expiresAt:string}=null;
  if(!absent(installed)){if(realpathSync(installed)!==installed)throw new Error('Canonical installed certificate required');const c=new X509Certificate(privateRead(installed,65536));if(!c.checkHost(a.hostname,{subject:'never'}))throw new Error('Installed certificate identity mismatch');previous={fingerprint:c.fingerprint256,expiresAt:c.validTo};}
  requireRenewalWindow(review,previous);
  const plugins=command('/usr/bin/certbot',['plugins','--config','/dev/null'],30000);
  const pluginAvailable=/^\* dns-cloudflare\s*$/m.test(plugins);
  if(mode==='--preview'){console.log(JSON.stringify({...review,status:pluginAvailable?'certificate_request_review':'certificate_plugin_unavailable'},null,2));return;}
  if(!pluginAvailable)throw new Error('Required DNS plugin unavailable');
  // Read only to enforce private regular-file metadata; never expose provider credential content.
  privateRead(join(root,'cloudflare-acme.ini'),8192);
  for(const n of names.slice(0,3))mkdirSync(join(root,n),{mode:0o700});
  const result=spawnSync('/usr/bin/certbot',certificateArguments(review,root),{env:commandEnv,stdio:'ignore',timeout:300000});
  if(result.error||result.status!==0)throw new Error('Issuance refused or uncertain');
  const archive=join(root,'acme-config','archive',review.certName),live=join(root,'acme-config','live',review.certName);
  privateDirectory(join(root,'acme-config'));
  function lineageFile(name:string){const p=realpathSync(join(live,name));if(!p.startsWith(archive+'/'))throw new Error('Unexpected certificate lineage');if(name==='privkey.pem')return privateRead(p,32768);const fd=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const st=fstatSync(fd);if(!st.isFile()||st.uid!==0||st.nlink!==1||(st.mode&0o022)!==0||st.size>65536)throw new Error('Invalid certificate lineage file');return readFileSync(fd);}finally{closeSync(fd);}}
  // Certbot may write a public-readable chain inside the private root; the key remains private.
  const chain=lineageFile('fullchain.pem'),key=lineageFile('privkey.pem');
  const certificate=inspectOriginCertificate(a.hostname,chain,key);
  if(previous&&certificate.leafFingerprint===previous.fingerprint)throw new Error('No new certificate observed');
  command('/usr/bin/openssl',['verify','-purpose','sslserver','-verify_hostname',a.hostname,'-untrusted',join(live,'fullchain.pem'),join(live,'fullchain.pem')]);
  const dest=join(root,'certificate-candidate');mkdirSync(dest,{mode:0o700});
  write(join(dest,'origin-fullchain.pem'),chain);write(join(dest,'origin-privkey.pem'),key);
  const receipt={...review,certificate,status:'certificate_candidate_staged'};
  write(join(dest,'certificate-receipt.json'),Buffer.from(JSON.stringify(receipt,null,2)+'\n'));
  console.log(JSON.stringify(receipt,null,2));
 });
}
main().catch(()=>{console.error('Certificate issuance refused or incomplete. Inspect private evidence; never retry blindly. No certificate was installed.');process.exitCode=1;});
