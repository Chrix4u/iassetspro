/** Read the exact untrusted portal request without elevating its authority. */
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {parseRequestReceipt} from './vendor-request-ledger';
export function readProtectedReceipt(root:string,uid:number,requestId:string){
 if(!isAbsolute(root)||!Number.isSafeInteger(uid)||uid<=0||!/^[a-f0-9]{64}$/.test(requestId))throw new Error('Exact portal receipt identity required');
 const check=()=>{const s=lstatSync(root);if(!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700||realpathSync(root)!==root)throw new Error('Canonical private receipt register required');return s;};
 const before=check(),fd=openSync(join(root,requestId+'.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||s.nlink!==1||(s.mode&0o7777)!==0o600||s.size<1||s.size>65536)throw new Error('Private receipt record required');
  const data=Buffer.alloc(s.size);let offset=0;
  while(offset<data.length){const n=readSync(fd,data,offset,data.length-offset,null);if(!n)throw new Error('Incomplete receipt');offset+=n;}
  if(readSync(fd,Buffer.alloc(1),0,1,null)!==0)throw new Error('Receipt grew');
  const end=fstatSync(fd),after=check();
  if(s.size!==end.size||s.mtimeMs!==end.mtimeMs||s.ctimeMs!==end.ctimeMs||after.ino!==before.ino||after.dev!==before.dev)throw new Error('Receipt changed');
  const receipt=parseRequestReceipt(JSON.parse(data.toString('utf8')));
  if(receipt.id!==requestId)throw new Error('Receipt identity mismatch');
  return receipt;
 }finally{closeSync(fd);}
}
