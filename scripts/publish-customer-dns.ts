import {parseRecoveryEvidence} from '../src/lib/customer-recovery-evidence';
/** Operator-only create-only publication. No reverse proxy, certificate or zone-wide changes. */
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {loadCommissioningInputs,privateRead,withDeploymentLock} from './customer-commissioning-inputs';
import {reviewRuntimeInstallation} from '../src/lib/customer-runtime-installation';
import {reviewCustomerStartup} from '../src/lib/customer-startup';
import {parseFirstAdminIdentity} from '../src/lib/customer-first-admin';
import {parsePublicationPolicy,executePublication,verifyPublishedCustomer} from '../src/lib/customer-publication';
import {cloudflarePublicationOperations,verifyOriginHttps} from '../src/lib/customer-cloudflare-publication';
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='--preview'&&!digest||(mode==='--apply'||mode==='--verify')&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private root invocation required');
 await withDeploymentLock(async()=>{
  const {plan,files,json}=loadCommissioningInputs(root);
  const inventory=json('allocation-inventory.json',4194304) as {approvedZone:string};
  const policy=parsePublicationPolicy(json('publication-policy.json',8192),plan,inventory.approvedZone);
  const runtime=json('runtime-installation-policy.json',8192) as {artifactSha256?:unknown;minimumFreeBytes?:unknown};
  if(!runtime||Object.keys(runtime).length!==2||typeof runtime.artifactSha256!=='string'||typeof runtime.minimumFreeBytes!=='number')throw new Error('Reviewed runtime policy required');
  const installation=reviewRuntimeInstallation(plan,files,runtime.artifactSha256,runtime.minimumFreeBytes);
  const identity=parseFirstAdminIdentity(json('first-admin-identity.json',8192)),startup=reviewCustomerStartup(plan,installation.installationDigest,identity);
  const receipt=json('startup-receipt.json',16384) as Record<string,unknown>;
  if(startup.startupDigest!==policy.startupDigest||receipt.status!=='loopback_runtime_started'||typeof receipt.administratorId!=='string'||!receipt.administratorId||Object.entries(startup).some(([k,v])=>JSON.stringify(receipt[k])!==JSON.stringify(v)))throw new Error('Matching reviewed startup receipt required');
  const recovery=privateRead(join(root,'recovery-evidence.json'),1048576);
  parseRecoveryEvidence(JSON.parse(recovery.toString('utf8')),plan);
  if(createHash('sha256').update(recovery).digest('hex')!==policy.recoveryEvidenceDigest)throw new Error('Reviewed recovery evidence mismatch');
  const token=privateRead(join(root,'cloudflare-publication.token'),1024).toString('utf8').trim();
  const ops=cloudflarePublicationOperations(policy,plan.allocation.hostname,token);
  const result=mode==='--verify'?await verifyPublishedCustomer(plan,policy,ops,()=>verifyOriginHttps(plan.allocation.hostname,plan.allocation.hostname),digest!):await executePublication(plan,policy,mode as '--preview'|'--apply',ops,digest);
  console.log(JSON.stringify(result,null,2));
 });
}
main().catch(()=>{console.error('Publication refused or outcome uncertain. Inspect private operator and provider evidence; do not retry automatically.');process.exitCode=1;});
