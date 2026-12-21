/** File-only bridge between reviewed publisher, independent broker and worker. */
import {createHash,randomUUID} from 'node:crypto';
import {closeSync,constants,fchownSync,fchmodSync,fsyncSync,fstatSync,linkSync,lstatSync,openSync,readSync,readdirSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {parseRequestReceipt} from './vendor-request-ledger';
import {ownerAuthorizationSigningBytes,parseOwnerAuthorizationPayload} from './vendor-owner-authorization';
export const brokerReviewRoot='/var/lib/iassetspro-owner-broker-reviews';
export const brokerOutboxRoot='/var/lib/iassetspro-owner-broker/outbox';
const sha=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function directory(root:string,uid:number,mode:number,gid?:number){
 const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==mode||gid!==undefined&&s.gid!==gid)throw new Error('Protected broker directory required');return s;
}
export function readBrokerFile(root:string,name:string,uid:number,dirMode:number,fileMode:number,max:number,gid?:number){
 if(!/^[A-Za-z0-9_.-]{1,180}$/.test(name)||name==='.'||name==='..')throw new Error('Protected broker filename required');
 const before=directory(root,uid,dirMode,gid),fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||s.nlink!==1||(s.mode&0o7777)!==fileMode||gid!==undefined&&s.gid!==gid||s.size<1||s.size>max)throw new Error('Protected broker file required');
  const data=Buffer.alloc(s.size);let n=0;while(n<data.length){const c=readSync(fd,data,n,data.length-n,null);if(!c)throw new Error('Incomplete broker file');n+=c;}
  const end=fstatSync(fd),after=directory(root,uid,dirMode,gid);
  if(readSync(fd,Buffer.alloc(1),0,1,null)!==0||end.size!==s.size||end.mtimeMs!==s.mtimeMs||end.ctimeMs!==s.ctimeMs||before.ino!==after.ino||before.dev!==after.dev)throw new Error('Broker file changed');
  return data;
 }finally{closeSync(fd);}
}
function sync(root:string){const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
export function publishBrokerReview(root:string,gid:number,receiptInput:unknown,review:unknown){
 const receipt=parseRequestReceipt(receiptInput);directory(root,0,0o750,gid);
 const data=JSON.stringify({version:1,receipt,review});
 if(Buffer.byteLength(data)>393216)throw new Error('Broker review capacity exceeded');
 const file=join(root,receipt.id+'.json'),tmp=join(root,'.pending-'+randomUUID());
 try{const s=lstatSync(file);if(!s.isFile()||s.uid!==0||s.gid!==gid||s.nlink!==1||(s.mode&0o7777)!==0o640)throw new Error('Unexpected prior broker review');}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{try{writeFileSync(fd,data);fchownSync(fd,0,gid);fchmodSync(fd,0o640);fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,file);sync(root);}finally{try{unlinkSync(tmp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
}
export function loadBrokerReview(root:string,gid:number,requestId:string){
 if(!sha(requestId))throw new Error('Exact review identity required');
 const raw:unknown=JSON.parse(readBrokerFile(root,requestId+'.json',0,0o750,0o640,393216,gid).toString('utf8'));
 if(!record(raw)||Object.keys(raw).length!==3||raw.version!==1||!Object.hasOwn(raw,'review'))throw new Error('Exact review package required');
 const receipt=parseRequestReceipt(raw.receipt);if(receipt.id!==requestId)throw new Error('Broker review identity mismatch');
 return {receipt,review:raw.review};
}
function parseDelivery(raw:unknown){
 if(!record(raw)||Object.keys(raw).length!==4||raw.version!==1||!Object.hasOwn(raw,'review')||!record(raw.envelope)||Object.keys(raw.envelope).length!==2||typeof raw.envelope.signature!=='string')throw new Error('Exact broker delivery required');
 const receipt=parseRequestReceipt(raw.receipt),payload=parseOwnerAuthorizationPayload(raw.envelope.payload);
 if(payload.requestId!==receipt.id||payload.customerId!==receipt.draft.customerId)throw new Error('Delivery target mismatch');
 const fingerprint=createHash('sha256').update(ownerAuthorizationSigningBytes(payload)).digest('hex');
 return {receipt,review:raw.review,envelope:raw.envelope,payload,fingerprint};
}
export function deliverOwnerAuthorization(root:string,uid:number,requestId:string,data:{receipt:unknown;review:unknown;envelope:unknown}){
 directory(root,uid,0o700);
 const raw={version:1,...data},v=parseDelivery(raw),encoded=JSON.stringify(raw);
 if(v.receipt.id!==requestId||Buffer.byteLength(encoded)>524288||readdirSync(root).length>=2048)throw new Error('Broker delivery refused or capacity exceeded');
 const path=join(root,requestId+'-'+v.fingerprint+'.json'),temp=join(root,'.pending-'+randomUUID());
 const fd=openSync(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{try{writeFileSync(fd,encoded);fsyncSync(fd);}finally{closeSync(fd);}linkSync(temp,path);unlinkSync(temp);sync(root);}finally{try{unlinkSync(temp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
 return v.fingerprint;
}
export function readOwnerDelivery(root:string,uid:number,requestId:string,fingerprint:string){
 if(!sha(requestId)||!sha(fingerprint))throw new Error('Exact broker delivery identity required');
 const v=parseDelivery(JSON.parse(readBrokerFile(root,requestId+'-'+fingerprint+'.json',uid,0o700,0o600,524288).toString('utf8')));
 if(v.receipt.id!==requestId||v.fingerprint!==fingerprint)throw new Error('Broker delivery identity mismatch');
 return v;
}
export function ownerDeliveries(root:string,uid:number,customerId:string){
 directory(root,uid,0o700);const names=readdirSync(root);
 if(names.length>2048)throw new Error('Broker delivery capacity exceeded');
 return names.filter(n=>/^[a-f0-9]{64}-[a-f0-9]{64}\.json$/.test(n)).map(n=>readOwnerDelivery(root,uid,n.slice(0,64),n.slice(65,129))).filter(x=>x.payload.customerId===customerId).sort((a,b)=>a.payload.issuedAt.localeCompare(b.payload.issuedAt));
}

export function pendingOwnerDeliveries(root:string,uid:number,customerId:string,now=new Date()){
 return ownerDeliveries(root,uid,customerId).filter(x=>Date.parse(x.payload.issuedAt)<=now.getTime()&&Date.parse(x.payload.expiresAt)>now.getTime());
}
