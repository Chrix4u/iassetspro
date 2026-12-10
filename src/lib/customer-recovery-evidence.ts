import {createHash} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const date=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export const recoveryKinds=['database','storage','configuration','runtime'] as const;
export type RecoveryArtifact={kind:typeof recoveryKinds[number];sha256:string;bytes:number};
export type RecoveryManifest={version:1;customerId:string;database:string;release:string;planDigest:string;capturedAt:string;artifacts:RecoveryArtifact[]};
export function parseRecoveryManifest(raw:unknown,plan:CustomerInstallationPlan):RecoveryManifest{
 const a=plan.allocation;
 if(!rec(raw)||!exact(raw,['version','customerId','database','release','planDigest','capturedAt','artifacts'])||raw.version!==1||raw.customerId!==a.customerId||raw.database!==a.bootstrap.database||raw.release!==a.release||raw.planDigest!==plan.digest||!date(raw.capturedAt)||!Array.isArray(raw.artifacts)||raw.artifacts.length!==4)throw new Error('Exact customer recovery manifest required');
 const artifacts=recoveryKinds.map(kind=>{
  const matches=(raw.artifacts as unknown[]).filter(x=>rec(x)&&x.kind===kind),x=matches[0];
  if(matches.length!==1||!rec(x)||!exact(x,['kind','sha256','bytes'])||!sha(x.sha256)||typeof x.bytes!=='number'||!Number.isSafeInteger(x.bytes)||x.bytes<=0)throw new Error('Complete backup artifact evidence required');
  return {kind,sha256:x.sha256,bytes:x.bytes};
 });
 return {version:1,customerId:a.customerId,database:a.bootstrap.database,release:a.release,planDigest:plan.digest,capturedAt:raw.capturedAt,artifacts};
}
export const recoveryManifestDigest=(m:RecoveryManifest)=>createHash('sha256').update(JSON.stringify(m)).digest('hex');
/** Typed, target-bound operator attestation, NOT an independent signature or proof of execution. */
export function parseRecoveryEvidence(raw:unknown,plan:CustomerInstallationPlan,now=new Date(),maxAgeHours=24){
 if(!rec(raw)||!exact(raw,['version','status','manifest','manifestDigest','restoredAt','restoreDatabase','restoreHostId','sourceHostId','checks','reviewedBy','reference'])||raw.version!==1||raw.status!=='restore_verified'||!date(raw.restoredAt)||typeof raw.restoreDatabase!=='string'||typeof raw.restoreHostId!=='string'||typeof raw.sourceHostId!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(raw.restoreHostId)||! /^[A-Za-z0-9_-]{1,128}$/.test(raw.sourceHostId)||raw.sourceHostId===raw.restoreHostId||typeof raw.reviewedBy!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(raw.reviewedBy)||typeof raw.reference!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(raw.reference))throw new Error('Independently reviewed isolated restore evidence required');
 const m=parseRecoveryManifest(raw.manifest,plan);
 if(raw.manifestDigest!==recoveryManifestDigest(m)||!/^iassetspro_restore_[a-z0-9_]{1,42}$/.test(raw.restoreDatabase)||raw.restoreDatabase===m.database||!Number.isFinite(now.getTime())||!Number.isSafeInteger(maxAgeHours)||maxAgeHours<1||maxAgeHours>168||Date.parse(m.capturedAt)>Date.parse(raw.restoredAt)||Date.parse(raw.restoredAt)>now.getTime()||now.getTime()-Date.parse(m.capturedAt)>maxAgeHours*3600000)throw new Error('Fresh isolated restore must match exact backup manifest');
 const checks=['databaseRestored','databaseIntegrity','storageRestored','configurationRestored','runtimeVerified','applicationSmokePassed','offHostCopyVerified'];
 if(!rec(raw.checks)||!exact(raw.checks,checks)||checks.some(k=>(raw.checks as Record<string,unknown>)[k]!==true))throw new Error('All recovery acceptance checks required');
 return {manifest:m,manifestDigest:raw.manifestDigest,restoredAt:raw.restoredAt,restoreDatabase:raw.restoreDatabase,reviewedBy:raw.reviewedBy,reference:raw.reference};
}
export function verifyRecoveryArtifact(expected:RecoveryArtifact,actual:{sha256:string;bytes:number}){
 if(expected.sha256!==actual.sha256||expected.bytes!==actual.bytes)throw new Error('Backup artifact integrity mismatch: '+expected.kind);
}
