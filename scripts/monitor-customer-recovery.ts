/** Scheduled read-only customer recovery evidence inspection. No service or database changes. */
import {join} from 'node:path';
import {privateDirectory,privateRead,withDeploymentLock} from './customer-commissioning-inputs';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {parseRecoveryMonitorPolicy,inspectRecoveryReadiness} from '../src/lib/customer-recovery-monitor';
import {hashPrivateBackup} from '../src/lib/customer-backup';
async function main(){
 const [root,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length)throw new Error('Private operator invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);
  const read=(name:string,max:number)=>JSON.parse(privateRead(join(root,name),max).toString()) as unknown;
  const plan=prepareCustomerInstallation(read('installation.json',8192),read('allocation-inventory.json',4194304));
  const policy=parseRecoveryMonitorPolicy(read('recovery-monitor-policy.json',8192)),dir=join(root,'recovery-artifacts');
  const names={database:'database.dump',storage:'storage.tar',configuration:'configuration.tar',runtime:'runtime.tar.gz'};
  const result=await inspectRecoveryReadiness(plan,policy,()=>{privateDirectory(dir);return JSON.parse(privateRead(join(dir,'backup-manifest.json'),1048576).toString());},()=>read('recovery-evidence.json',1048576),async artifact=>{privateDirectory(dir);return hashPrivateBackup(join(dir,names[artifact.kind]));});
  console.log(JSON.stringify(result));if(result.status!=='evidence_current')process.exitCode=2;
 });
}
main().catch(()=>{console.error('Recovery monitor unavailable; inspect private evidence and lock state.');process.exitCode=1;});
