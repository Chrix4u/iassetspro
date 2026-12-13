/** Browser-to-operator handoff of an independently signed envelope. No write connection or signing key. */
import {closeSync,constants,fsyncSync,fstatSync,linkSync,lstatSync,openSync,readFileSync,readdirSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {isAbsolute,join} from 'node:path';
import {parseRequestReceipt,type RequestReceipt} from './vendor-request-ledger';
import {verifyVendorLicenseApproval,type ApprovalAuthority} from './vendor-license-approval';
import type {VendorCustomer} from './vendor-customer-registry';
type Target={host:string;port:number;database:string};
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const iso=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export type ApprovalHandoff={version:1;receipt:RequestReceipt;envelope:unknown;fingerprint:string;submittedAt:string;submittedBy:string;expiresAt:string};
export function parseApprovalHandoff(raw:unknown):ApprovalHandoff{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid handoff');
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==7||r.version!==1||!hash(r.fingerprint)||!iso(r.submittedAt)||!iso(r.expiresAt)||typeof r.submittedBy!=='string'||!/^[A-Za-z0-9_-]{1,63}$/.test(r.submittedBy)||!Object.hasOwn(r,'envelope'))throw new Error('Invalid handoff fields');
 return {version:1,receipt:parseRequestReceipt(r.receipt),envelope:r.envelope,fingerprint:r.fingerprint,submittedAt:r.submittedAt,submittedBy:r.submittedBy,expiresAt:r.expiresAt};
}
export function createApprovalHandoffStore(root:string,uid:number){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private approval handoff directory required');};
 const names=()=>{check();const n=readdirSync(root);if(n.length>5000)throw new Error('Approval inbox capacity requires review');return n;};
 const read=(name:string)=>{if(!/^[a-f0-9]{64}-[a-f0-9]{64}\.json$/.test(name))throw new Error('Invalid handoff name');check();const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||(s.mode&0o7777)!==0o600||s.nlink!==1||s.size>196608)throw new Error('Invalid private handoff file');const r=parseApprovalHandoff(JSON.parse(readFileSync(fd,'utf8')));if(name!==r.receipt.id+'-'+r.fingerprint+'.json')throw new Error('Handoff filename mismatch');return r;}finally{closeSync(fd);}};
 const sync=()=>{const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}};
 check();
 return {
  submit(receipt:RequestReceipt,envelope:unknown,authorities:ApprovalAuthority[],customer:VendorCustomer,target:Target,submittedBy:string,now=new Date()){
   const approval=verifyVendorLicenseApproval(envelope,authorities,customer,target,now,receipt);
   if(approval.requestId!==receipt.id||!/^[A-Za-z0-9_-]{1,63}$/.test(submittedBy))throw new Error('Receipt-bound signed approval required');
   const record:ApprovalHandoff={version:1,receipt,envelope,fingerprint:approval.approvalFingerprint,submittedAt:now.toISOString(),submittedBy,expiresAt:approval.expiresAt};
   const filename=receipt.id+'-'+record.fingerprint+'.json',existing=names();
   if(existing.includes(filename)){const saved=read(filename);const verified=verifyVendorLicenseApproval(saved.envelope,authorities,customer,target,now,saved.receipt);if(verified.approvalFingerprint!==record.fingerprint||saved.receipt.id!==receipt.id||saved.expiresAt!==verified.expiresAt)throw new Error('Existing approval mismatch');return saved;}
   if(existing.length>=5000||existing.filter(n=>n.startsWith(receipt.id+'-')).length>=100)throw new Error('Approval inbox capacity requires review');
   const data=JSON.stringify(record);if(Buffer.byteLength(data)>196608)throw new Error('Approval handoff too large');
   const tmp=join(root,'.pending-'+randomUUID()),fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}try{linkSync(tmp,join(root,filename));}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}}
   finally{unlinkSync(tmp);}
   sync();
   const saved=read(filename);const verified=verifyVendorLicenseApproval(saved.envelope,authorities,customer,target,now,saved.receipt);if(verified.approvalFingerprint!==record.fingerprint||saved.receipt.id!==receipt.id||saved.expiresAt!==verified.expiresAt)throw new Error('Saved approval mismatch');
   return saved;
  },
  list(receipt:RequestReceipt){const matching=names().filter(n=>n.startsWith(receipt.id+'-')&&/^[a-f0-9]{64}-[a-f0-9]{64}\.json$/.test(n));if(matching.length>100)throw new Error('Approval history capacity requires review');return matching.map(read).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt));}
 };
}
export type ApprovalHandoffStore=ReturnType<typeof createApprovalHandoffStore>;
