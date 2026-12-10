/** Read-only, manifest-bound backup structure inspection; not a restoration. */
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {privateDirectory,privateRead,withDeploymentLock,command} from './customer-commissioning-inputs';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {parseRecoveryManifest,recoveryManifestDigest,verifyRecoveryArtifact} from '../src/lib/customer-recovery-evidence';
import {hashPrivateBackup} from '../src/lib/customer-backup';
async function main(){
 const [root,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length)throw new Error('Private operator invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);
  const read=(path:string,max:number)=>JSON.parse(privateRead(path,max).toString()) as unknown;
  const plan=prepareCustomerInstallation(read(join(root,'installation.json'),8192),read(join(root,'allocation-inventory.json'),4194304)),a=plan.allocation;
  const dir=join(root,'recovery-artifacts');privateDirectory(dir);
  const manifest=parseRecoveryManifest(read(join(dir,'backup-manifest.json'),1048576),plan);
  if(Date.parse(manifest.capturedAt)>Date.now())throw new Error('Future backup manifest');
  const names={database:'database.dump',storage:'storage.tar',configuration:'configuration.tar',runtime:'runtime.tar.gz'};
  const results:Record<string,unknown>[]=[];
  for(const artifact of manifest.artifacts){
   const path=join(dir,names[artifact.kind]);verifyRecoveryArtifact(artifact,await hashPrivateBackup(path));
   if(artifact.kind==='database'){
    const listing=command('/usr/bin/pg_restore',['--list',path],30000);
    if(!listing.includes('TOC Entries:')||!listing.includes('Format: CUSTOM'))throw new Error('Unexpected database archive format');
    results.push({kind:'database',catalogueReadable:true});
   }else{
    const result=JSON.parse(command('/usr/bin/python3',[join(dirname(fileURLToPath(import.meta.url)),'inspect_customer_recovery_archive.py'),path,artifact.kind,a.customerId,a.release],600000)) as Record<string,unknown>;
    if(result.kind!==artifact.kind||!Number.isSafeInteger(result.members)||!Number.isSafeInteger(result.expandedBytes))throw new Error('Invalid archive observation');
    results.push(result);
   }
   verifyRecoveryArtifact(artifact,await hashPrivateBackup(path));
  }
  console.log(JSON.stringify({status:'archive_structure_verified_not_restored',customerId:a.customerId,manifestDigest:recoveryManifestDigest(manifest),results,restorePerformed:false,offHostVerified:false}));
 });
}
main().catch(()=>{console.error('Backup structure inspection refused. Review private archive evidence.');process.exitCode=1;});
