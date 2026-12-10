/** Read-only integrity verification of independently created, isolated customer backup artifacts. */
import {hashPrivateBackup} from '../src/lib/customer-backup';
import {join} from 'node:path';
import {privateDirectory,privateRead,withDeploymentLock,loadCommissioningInputs} from './customer-commissioning-inputs';
import {parseRecoveryEvidence,verifyRecoveryArtifact} from '../src/lib/customer-recovery-evidence';
async function main(){
 const [root,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length)throw new Error('Private operator invocation required');
 await withDeploymentLock(async()=>{
  const {plan}=loadCommissioningInputs(root);
  const evidence=parseRecoveryEvidence(JSON.parse(privateRead(join(root,'recovery-evidence.json'),1048576).toString()),plan);
  const dir=join(root,'recovery-artifacts');privateDirectory(dir);
  const names={database:'database.dump',storage:'storage.tar',configuration:'configuration.tar',runtime:'runtime.tar.gz'};
  for(const artifact of evidence.manifest.artifacts)verifyRecoveryArtifact(artifact,await hashPrivateBackup(join(dir,names[artifact.kind])));
  console.log(JSON.stringify({status:'backup_artifacts_integrity_verified',customerId:plan.allocation.customerId,manifestDigest:evidence.manifestDigest,artifacts:4,restoreAttestation:'operator_supplied'},null,2));
 });
}
main().catch(()=>{console.error('Recovery integrity verification refused. Inspect private evidence.');process.exitCode=1;});
