import type {CustomerInstallationPlan} from './customer-installation-plan';
import {parseRecoveryManifest,parseRecoveryEvidence,recoveryManifestDigest,verifyRecoveryArtifact,type RecoveryArtifact} from './customer-recovery-evidence';
export type RecoveryMonitorPolicy={version:1;maxBackupAgeHours:number;maxRestoreAgeHours:number};
export function parseRecoveryMonitorPolicy(raw:unknown):RecoveryMonitorPolicy{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Exact monitor policy required');
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==3||r.version!==1||typeof r.maxBackupAgeHours!=='number'||!Number.isSafeInteger(r.maxBackupAgeHours)||r.maxBackupAgeHours<1||r.maxBackupAgeHours>168||typeof r.maxRestoreAgeHours!=='number'||!Number.isSafeInteger(r.maxRestoreAgeHours)||r.maxRestoreAgeHours<r.maxBackupAgeHours||r.maxRestoreAgeHours>168)throw new Error('Explicit backup and restore freshness policy required');
 return {version:1,maxBackupAgeHours:r.maxBackupAgeHours,maxRestoreAgeHours:r.maxRestoreAgeHours};
}
type Check='passed'|'missing_or_invalid'|'stale'|'mismatch'|'not_checked';
export async function inspectRecoveryReadiness(plan:CustomerInstallationPlan,policy:RecoveryMonitorPolicy,readManifest:()=>unknown,readReceipt:()=>unknown,inspectArtifact:(artifact:RecoveryArtifact)=>Promise<{sha256:string;bytes:number}>,now=new Date()){
 if(!Number.isFinite(now.getTime()))throw new Error('Valid observation time required');
 let backup:Check='missing_or_invalid',restore:Check='missing_or_invalid',integrity:Check='not_checked',capturedAt:string|null=null,restoredAt:string|null=null,manifestDigest:string|null=null;
 let manifest:ReturnType<typeof parseRecoveryManifest>|undefined;
 try{
  const m=parseRecoveryManifest(readManifest(),plan),age=now.getTime()-Date.parse(m.capturedAt);
  if(age<0)throw new Error('Future capture');
  manifest=m;capturedAt=m.capturedAt;manifestDigest=recoveryManifestDigest(m);
  backup=age>policy.maxBackupAgeHours*3600000?'stale':'passed';
 }catch{/* Unavailable evidence is never healthy. */}
 if(manifest){
  try{for(const a of manifest.artifacts)verifyRecoveryArtifact(a,await inspectArtifact(a));integrity='passed';}catch{integrity='mismatch';}
 }
 try{
  const r=parseRecoveryEvidence(readReceipt(),plan,now,168);
  restoredAt=r.restoredAt;
  if(!manifest||r.manifest.capturedAt>manifest.capturedAt||r.manifest.capturedAt===manifest.capturedAt&&r.manifestDigest!==manifestDigest)restore='mismatch';
  else restore=now.getTime()-Date.parse(r.manifest.capturedAt)>policy.maxRestoreAgeHours*3600000?'stale':'passed';
 }catch{/* Reject missing, foreign, malformed or older-than-maximum evidence. */}
 return {version:1,customerId:plan.allocation.customerId,release:plan.allocation.release,observedAt:now.toISOString(),status:backup==='passed'&&restore==='passed'&&integrity==='passed'?'evidence_current':'attention_required',backup,integrity,restore,capturedAt,restoredAt,manifestDigest,restoreAttestation:'operator_supplied' as const};
}
