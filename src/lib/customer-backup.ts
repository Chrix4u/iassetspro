/** Cold backup of a NEW isolated customer installation; no service stop or restore. */
import {createHash} from 'node:crypto';
import {closeSync,constants,createReadStream,fstatSync,openSync} from 'node:fs';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import type {RecoveryArtifact,RecoveryManifest} from './customer-recovery-evidence';
export async function hashPrivateBackup(path:string,uid=0){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const before=fstatSync(fd);
  if(!before.isFile()||before.uid!==uid||(before.mode&0o077)!==0||before.nlink!==1||!before.size)throw new Error('Private backup artifact required');
  const h=createHash('sha256');let bytes=0;
  for await(const chunk of createReadStream(path,{fd,autoClose:false})){h.update(chunk);bytes+=chunk.length;}
  const after=fstatSync(fd);
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||bytes!==before.size)throw new Error('Backup changed during inspection');
  return {sha256:h.digest('hex'),bytes};
 }finally{closeSync(fd);}
}
export function reviewColdBackup(plan:CustomerInstallationPlan,installationDigest:string,minimumFreeBytes:number){
 if(!/^[a-f0-9]{64}$/.test(installationDigest)||!Number.isSafeInteger(minimumFreeBytes)||minimumFreeBytes<1)throw new Error('Exact reviewed backup policy required');
 const a=plan.allocation,body={version:1,planDigest:plan.digest,installationDigest,minimumFreeBytes,customerId:a.customerId,database:a.bootstrap.database,release:a.release,storageRoot:a.storage.dataRoot,configRoot:a.storage.configRoot,services:[a.app.service,a.redis.service]};
 return {...body,backupDigest:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}
export function buildBackupManifest(plan:CustomerInstallationPlan,artifacts:RecoveryArtifact[],capturedAt:Date):RecoveryManifest{
 const a=plan.allocation;
 return {version:1,customerId:a.customerId,database:a.bootstrap.database,release:a.release,planDigest:plan.digest,capturedAt:capturedAt.toISOString(),artifacts};
}
