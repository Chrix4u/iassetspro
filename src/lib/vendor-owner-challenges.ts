/** Broker-owned durable challenges. The console must never own this directory.
 * No credentials, factor codes or session cookies are stored here.
 */
import {randomBytes} from 'node:crypto';
import {closeSync,constants,fsyncSync,fstatSync,lstatSync,openSync,readSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
const sha=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
export type ChallengeBinding={ownerId:string;customerId:string;requestId:string;reviewFingerprint:string;planDigest:string;policyRevision:string;credentialRevision:string;sessionBinding:string;expiresAt:string};
export type OwnerChallenge=ChallengeBinding&{version:1;challengeId:string;issuedAt:string};
function parse(raw:unknown):OwnerChallenge{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid challenge');
 const r=raw as Record<string,unknown>;
 const keys=['version','challengeId','ownerId','customerId','requestId','reviewFingerprint','planDigest','policyRevision','credentialRevision','sessionBinding','issuedAt','expiresAt'];
 if(Object.keys(r).length!==keys.length||!keys.every(k=>Object.hasOwn(r,k))||r.version!==1||!id(r.ownerId)||!id(r.customerId)||!['challengeId','requestId','reviewFingerprint','planDigest','policyRevision','credentialRevision','sessionBinding'].every(k=>sha(r[k]))||!iso(r.issuedAt)||!iso(r.expiresAt)||Date.parse(r.expiresAt)<=Date.parse(r.issuedAt)||Date.parse(r.expiresAt)-Date.parse(r.issuedAt)>120000)throw new Error('Invalid challenge binding');
 return r as OwnerChallenge;
}
export function createOwnerChallengeStore(root:string,uid:number){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private broker challenge directory required');return s;};
 const sync=()=>{const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}};
 const write=(name:string,value:unknown)=>{check();const fd=openSync(join(root,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,JSON.stringify(value));fsyncSync(fd);}finally{closeSync(fd);}sync();};
 const read=(challengeId:string)=>{
  if(!sha(challengeId))throw new Error('Invalid challenge identity');const start=check();
  const fd=openSync(join(root,challengeId+'.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
   const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||(s.mode&0o7777)!==0o600||s.nlink!==1||s.size<1||s.size>8192)throw new Error('Invalid challenge file');
   const data=Buffer.alloc(s.size);let n=0;while(n<data.length){const c=readSync(fd,data,n,data.length-n,null);if(!c)throw new Error('Incomplete challenge');n+=c;}
   const after=fstatSync(fd),dir=check();if(readSync(fd,Buffer.alloc(1),0,1,null)!==0||after.size!==s.size||after.mtimeMs!==s.mtimeMs||after.ctimeMs!==s.ctimeMs||dir.ino!==start.ino||dir.dev!==start.dev)throw new Error('Challenge changed');
   const c=parse(JSON.parse(data.toString('utf8')));if(c.challengeId!==challengeId)throw new Error('Challenge identity mismatch');return c;
  }finally{closeSync(fd);}
 };
 check();
 return {
  issue(binding:ChallengeBinding,now=new Date()){
   if(!Number.isFinite(now.getTime())||readdirSync(root).length>=4096)throw new Error('Broker challenge capacity requires maintenance');
   const c=parse({version:1,...binding,challengeId:randomBytes(32).toString('hex'),issuedAt:now.toISOString()});
   // At most one challenge per owner per minute slot, across processes and
   // restarts. A consumed/failed challenge requires a new bounded issuance.
   write('rate-'+c.ownerId+'-'+Math.floor(now.getTime()/60000)+'.json',{version:1,issuedAt:c.issuedAt});
   write(c.challengeId+'.json',c);return c;
  },
  consume(challengeId:string,binding:ChallengeBinding,now=new Date()){
   const c=read(challengeId);
   if(!Number.isFinite(now.getTime())||now.getTime()<Date.parse(c.issuedAt)||now.getTime()>=Date.parse(c.expiresAt)||Object.entries(binding).some(([k,v])=>c[k as keyof OwnerChallenge]!==v))throw new Error('Challenge expired or transaction binding changed');
   // Claim before any credential verification. A failed or interrupted
   // attempt cannot reuse the challenge.
   write(challengeId+'.used.json',{version:1,challengeId,consumedAt:now.toISOString()});
   return c;
  }
 };
}
export type OwnerChallengeStore=ReturnType<typeof createOwnerChallengeStore>;
