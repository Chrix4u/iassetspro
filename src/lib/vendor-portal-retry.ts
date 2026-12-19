/** Root-only attestations for expired, unclaimed signed deliveries.
 * The portal may read these metadata-only files but cannot create or change
 * them. No claim, delivery, receipt, or authorization is ever deleted. */
import {randomUUID} from 'node:crypto';
import {closeSync,constants,fchmodSync,fsyncSync,linkSync,lstatSync,openSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {readBrokerFile} from './vendor-owner-broker-files';
export const portalRetryRoot='/var/lib/iassetspro-portal-retry';
type Delivery={receipt:{id:string};fingerprint:string;payload:{expiresAt:string}};
const sha=(v:string)=>/^[a-f0-9]{64}$/.test(v);
export function createPortalRetryStore(root:string,ownerUid=0){
 const dir=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==ownerUid||(s.mode&0o7777)!==0o2750)throw Error('Protected retry directory required');return s;};
 const name=(d:Delivery)=>{if(!sha(d.receipt.id)||!sha(d.fingerprint)||!Number.isFinite(Date.parse(d.payload.expiresAt)))throw Error('Invalid retry identity');return d.receipt.id+'-'+d.fingerprint+'.json';};
 const record=(d:Delivery)=>({version:1,requestId:d.receipt.id,fingerprint:d.fingerprint,expiresAt:d.payload.expiresAt});
 const expired=(d:Delivery,now:Date)=>Number.isFinite(now.getTime())&&Date.parse(d.payload.expiresAt)<=now.getTime();
 const allows=(d:Delivery,now=new Date())=>{
  if(!expired(d,now))return false;
  try{
   const s=dir(),v=JSON.parse(readBrokerFile(root,name(d),ownerUid,0o2750,0o640,1024,s.gid).toString('utf8'));
   return JSON.stringify(v)===JSON.stringify(record(d));
  }catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e;}
 };
 return {allows,
  /** Call only under the shared deployment lock; the claim check must be live. */
  mark(d:Delivery,claimed:()=>boolean,now=new Date()){
   if(!expired(d,now)||claimed())throw Error('Expiry and absent execution claim required');
   if(allows(d,now))return;
   const s=dir(),file=join(root,name(d)),tmp=join(root,'.pending-'+randomUUID());
   const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{
    try{writeFileSync(fd,JSON.stringify(record(d)));fchmodSync(fd,0o640);fsyncSync(fd);}finally{closeSync(fd);}
    if(lstatSync(tmp).gid!==s.gid||claimed())throw Error('Retry attestation refused');
    linkSync(tmp,file);
   }finally{unlinkSync(tmp);}
   const directory=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(directory);}finally{closeSync(directory);}
  }
 };
}
/** Every previous delivery must be expired AND individually attested safe.
 * An active or uncertain delivery always blocks fresh authorization. */
export function hasUnresolvedPortalDelivery(deliveries:readonly Delivery[],allows:(d:Delivery,now:Date)=>boolean,now=new Date()){
 return deliveries.some(d=>Date.parse(d.payload.expiresAt)>now.getTime()||!allows(d,now));
}
