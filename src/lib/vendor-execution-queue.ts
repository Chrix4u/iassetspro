/** Durable delivery of an already independently approved receipt. Queue state is
 * never authority to mutate customer data. The protected executor revalidates
 * the signed approval, target, plan, current recovery and completion evidence.
 */
import {closeSync,constants,fsyncSync,fstatSync,linkSync,lstatSync,openSync,readSync,readdirSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {isAbsolute,join} from 'node:path';
import type {ApprovalHandoff} from './vendor-approval-handoff';
import type {VendorConsoleOperator} from './vendor-console-operators';
import type {RequestReceipt} from './vendor-request-ledger';
import {canReadRequest} from './vendor-request-ledger';
import type {VendorCustomer} from './vendor-customer-registry';
import {verifyVendorLicenseApproval,type ApprovalAuthority} from './vendor-license-approval';

const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,63}$/.test(v);
const iso=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const filename=(r:string,f:string)=>{if(!hash(r)||!hash(f))throw new Error('Invalid execution job identity');return r+'-'+f+'.json';};
export type ExecutionJob={version:1;customerId:string;requestId:string;fingerprint:string;requestedBy:string;queuedAt:string;expiresAt:string};
export function parseExecutionJob(raw:unknown):ExecutionJob{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid execution job');
 const x=raw as Record<string,unknown>;
 if(Object.keys(x).length!==7||x.version!==1||!id(x.customerId)||!hash(x.requestId)||!hash(x.fingerprint)||!id(x.requestedBy)||!iso(x.queuedAt)||!iso(x.expiresAt)||x.queuedAt>=x.expiresAt)throw new Error('Invalid execution job fields');
 return {version:1,customerId:x.customerId,requestId:x.requestId,fingerprint:x.fingerprint,requestedBy:x.requestedBy,queuedAt:x.queuedAt,expiresAt:x.expiresAt};
}
export function mayQueueExecution(operator:VendorConsoleOperator,customer:VendorCustomer,receipt:RequestReceipt){
 return canReadRequest(receipt,customer,operator)&&operator.id===receipt.draft.requestedBy&&operator.requesterActors?.[customer.id]===receipt.draft.manifest.actorId;
}
export function createExecutionQueue(root:string,uid:number){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private execution queue required');return s;};
 const names=()=>{check();const n=readdirSync(root);if(n.length>5000)throw new Error('Execution queue capacity requires review');return n;};
 const read=(name:string)=>{
  if(!/^[a-f0-9]{64}-[a-f0-9]{64}\.json$/.test(name))throw new Error('Invalid execution job name');
  const start=check(),fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const s=fstatSync(fd);
   if(!s.isFile()||s.uid!==uid||(s.mode&0o7777)!==0o600||s.nlink!==1||s.size<1||s.size>8192)throw new Error('Private job record required');
   const data=Buffer.alloc(s.size);let offset=0;
   while(offset<data.length){const n=readSync(fd,data,offset,data.length-offset,null);if(n===0)throw new Error('Incomplete job record');offset+=n;}
   if(readSync(fd,Buffer.alloc(1),0,1,null)!==0)throw new Error('Job grew during read');
   const end=fstatSync(fd),dir=check();
   if(end.size!==s.size||end.mtimeMs!==s.mtimeMs||end.ctimeMs!==s.ctimeMs||dir.dev!==start.dev||dir.ino!==start.ino)throw new Error('Job changed during read');
   const job=parseExecutionJob(JSON.parse(data.toString('utf8')));
   if(filename(job.requestId,job.fingerprint)!==name)throw new Error('Execution job identity mismatch');
   return job;
  }finally{closeSync(fd);}
 };
 const sync=()=>{const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}};
 check();
 return {
  get(requestId:string,fingerprint:string){try{return read(filename(requestId,fingerprint));}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}},
  list(receipt:RequestReceipt){return names().filter(n=>n.startsWith(receipt.id+'-')&&/^[a-f0-9]{64}-[a-f0-9]{64}\.json$/.test(n)).map(read).filter(j=>j.customerId===receipt.draft.customerId&&j.requestedBy===receipt.draft.requestedBy);},
  jobs(){return names().filter(n=>/^[a-f0-9]{64}-[a-f0-9]{64}\.json$/.test(n)).map(read).sort((a,b)=>a.queuedAt.localeCompare(b.queuedAt));},
  submit(receipt:RequestReceipt,handoff:ApprovalHandoff,authorities:ApprovalAuthority[],customer:VendorCustomer,target:{host:string;port:number;database:string},operator:VendorConsoleOperator,now=new Date()){
   if(!mayQueueExecution(operator,customer,receipt)||JSON.stringify(handoff.receipt)!==JSON.stringify(receipt))throw new Error('Execution request scope mismatch');
   const a=verifyVendorLicenseApproval(handoff.envelope,authorities,customer,target,now,receipt);
   if(a.requestId!==receipt.id||a.approvalFingerprint!==handoff.fingerprint||a.expiresAt!==handoff.expiresAt)throw new Error('Exact signed handoff required');
   const job:ExecutionJob={version:1,customerId:customer.id,requestId:receipt.id,fingerprint:a.approvalFingerprint,requestedBy:operator.id,queuedAt:now.toISOString(),expiresAt:a.expiresAt};
   const name=filename(job.requestId,job.fingerprint),existing=names();
   if(!existing.includes(name)){
    if(existing.length>=5000||existing.filter(n=>n.startsWith(receipt.id+'-')).length>=100)throw new Error('Execution queue capacity requires review');
    const tmp=join(root,'.pending-'+randomUUID()),fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    try{try{writeFileSync(fd,JSON.stringify(job));fsyncSync(fd);}finally{closeSync(fd);}try{linkSync(tmp,join(root,name));}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}}finally{unlinkSync(tmp);}
    sync();
   }
   const saved=read(name);
   if(saved.customerId!==job.customerId||saved.requestedBy!==job.requestedBy||saved.expiresAt!==job.expiresAt||saved.queuedAt>now.toISOString())throw new Error('Saved execution job mismatch');
   return saved;
  }
 };
}
export type ExecutionQueue=ReturnType<typeof createExecutionQueue>;
