/** Root-controlled, one-shot execution claims. Never auto-clear an uncertain
 * attempt; the independently inspected customer audit is authoritative.
 */
import {closeSync,constants,fsyncSync,lstatSync,openSync,realpathSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import type {VerifiedOwnerAuthorization} from './vendor-owner-authorization';
import {parseExecutionJob,type ExecutionJob} from './vendor-execution-queue';
export function createExecutionAttempts(root:string,uid=0){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private worker attempt ledger required');};
 const path=(requestId:string)=>{if(!/^[a-f0-9]{64}$/.test(requestId))throw new Error('Invalid attempt identity');return join(root,requestId+'.json');};
 const has=(requestId:string)=>{check();try{const s=lstatSync(path(requestId));if(!s.isFile()||s.uid!==uid||(s.mode&0o7777)!==0o600||s.nlink!==1)throw new Error('Invalid worker attempt record');return true;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e;}};
 check();
 const createClaim=(requestId:string,record:unknown)=>{check();
  const fd=openSync(path(requestId),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{writeFileSync(fd,JSON.stringify(record));fsyncSync(fd);}finally{closeSync(fd);}
  const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(dir);}finally{closeSync(dir);}
 };
 return {has,claim(raw:ExecutionJob,now=new Date()){const job=parseExecutionJob(raw);createClaim(job.requestId,{version:1,job,claimedAt:now.toISOString()});},
 claimOwner(approval:VerifiedOwnerAuthorization,now=new Date()){
  if(approval.authorizationType!=='owner_mfa'||!Number.isFinite(now.getTime())||!Number.isFinite(Date.parse(approval.expiresAt))||Date.parse(approval.expiresAt)<=now.getTime()||!/^[-A-Za-z0-9_]{1,128}$/.test(approval.operators[0]??'')||approval.operators.length!==1||![approval.digest,approval.approvalFingerprint,approval.policyRevision,approval.reviewFingerprint].every(x=>/^[a-f0-9]{64}$/.test(x)))throw new Error('Verified current owner authorization required');
  createClaim(approval.requestId,{version:2,authorizationType:approval.authorizationType,requestId:approval.requestId,approvalFingerprint:approval.approvalFingerprint,policyRevision:approval.policyRevision,reviewFingerprint:approval.reviewFingerprint,claimedAt:now.toISOString()});
 }};
}
