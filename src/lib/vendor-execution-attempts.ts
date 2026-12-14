/** Root-controlled, one-shot execution claims. Never auto-clear an uncertain
 * attempt; the independently inspected customer audit is authoritative.
 */
import {closeSync,constants,fsyncSync,lstatSync,openSync,realpathSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {parseExecutionJob,type ExecutionJob} from './vendor-execution-queue';
export function createExecutionAttempts(root:string,uid=0){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private worker attempt ledger required');};
 const path=(requestId:string)=>{if(!/^[a-f0-9]{64}$/.test(requestId))throw new Error('Invalid attempt identity');return join(root,requestId+'.json');};
 const has=(requestId:string)=>{check();try{const s=lstatSync(path(requestId));if(!s.isFile()||s.uid!==uid||(s.mode&0o7777)!==0o600||s.nlink!==1)throw new Error('Invalid worker attempt record');return true;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e;}};
 check();
 return {has,claim(raw:ExecutionJob,now=new Date()){
  const job=parseExecutionJob(raw);check();
  const fd=openSync(path(job.requestId),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{writeFileSync(fd,JSON.stringify({version:1,job,claimedAt:now.toISOString()}));fsyncSync(fd);}finally{closeSync(fd);}
  const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(dir);}finally{closeSync(dir);}
 }};
}
