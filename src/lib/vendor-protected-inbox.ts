/** Read-only bridge from the portal's private signed handoff inbox.
 * The root worker supplies the reviewed directory and owner. The returned
 * envelope is still untrusted until the existing protected executor verifies it.
 */
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {parseApprovalHandoff} from './vendor-approval-handoff';

export function readProtectedInboxHandoff(root:string,uid:number,requestId:string,fingerprint:string){
 if(!isAbsolute(root)||!Number.isSafeInteger(uid)||uid<=0||!/^[a-f0-9]{64}$/.test(requestId)||!/^[a-f0-9]{64}$/.test(fingerprint))throw new Error('Reviewed inbox and exact job identity required');
 const check=()=>{const s=lstatSync(root);if(!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700||realpathSync(root)!==root)throw new Error('Canonical private portal inbox required');return s;};
 const before=check();
 const fd=openSync(join(root,requestId+'-'+fingerprint+'.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const f=fstatSync(fd);
  if(!f.isFile()||f.uid!==uid||(f.mode&0o7777)!==0o600||f.nlink!==1||f.size<1||f.size>196608)throw new Error('Private handoff record required');
  // Bound even concurrent writes by the console account to the checked length.
  const data=Buffer.alloc(f.size);let offset=0;
  while(offset<data.length){const n=readSync(fd,data,offset,data.length-offset,null);if(n===0)throw new Error('Incomplete inbox record');offset+=n;}
  if(readSync(fd,Buffer.alloc(1),0,1,null)!==0)throw new Error('Inbox record grew during read');
  const end=fstatSync(fd),after=check();
  if(data.length!==f.size||end.size!==f.size||end.mtimeMs!==f.mtimeMs||end.ctimeMs!==f.ctimeMs||after.ino!==before.ino||after.dev!==before.dev)throw new Error('Inbox changed during read');
  const handoff=parseApprovalHandoff(JSON.parse(data.toString('utf8')));
  if(handoff.receipt.id!==requestId||handoff.fingerprint!==fingerprint)throw new Error('Handoff identity mismatch');
  return handoff;
 }finally{closeSync(fd);}
}
