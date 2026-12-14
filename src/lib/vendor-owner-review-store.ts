/** Console-side read-only projection. An external reviewed operator publishes
 * the preview in a root-controlled directory; the console cannot write it.
 */
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {readOwnerReviewArtifact} from './vendor-owner-review';
import type {RequestReceipt} from './vendor-request-ledger';
import type {VendorCustomer} from './vendor-customer-registry';
import type {InspectionEndpoint} from './vendor-inspection-target';
export function createOwnerReviewReader(root:string){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==0||(s.mode&0o7777)!==0o750)throw new Error('Root-controlled preview directory required');return s;};
 check();
 return (receipt:RequestReceipt,customer:VendorCustomer,endpoint:InspectionEndpoint)=>{
  if(!/^[a-f0-9]{64}$/.test(receipt.id))throw new Error('Invalid request identity');
  const start=check();let fd:number;
  try{fd=openSync(join(root,receipt.id+'.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
  try{
   const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||s.gid!==start.gid||s.nlink!==1||(s.mode&0o7777)!==0o640||s.size<1||s.size>262144)throw new Error('Invalid protected preview file');
   const data=Buffer.alloc(s.size);let n=0;
   while(n<data.length){const count=readSync(fd,data,n,data.length-n,null);if(!count)throw new Error('Incomplete preview');n+=count;}
   if(readSync(fd,Buffer.alloc(1),0,1,null)!==0)throw new Error('Preview changed');
   const end=fstatSync(fd),dir=check();
   if(end.size!==s.size||end.mtimeMs!==s.mtimeMs||end.ctimeMs!==s.ctimeMs||dir.ino!==start.ino||dir.dev!==start.dev)throw new Error('Preview changed during review');
   return readOwnerReviewArtifact(JSON.parse(data.toString('utf8')),receipt,customer,endpoint);
  }finally{closeSync(fd);}
 };
}
