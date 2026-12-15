/** Self-service contact metadata, strictly separate from identity, credentials and authority. */
import {randomBytes} from 'node:crypto';
import {closeSync,constants,fstatSync,fsyncSync,lstatSync,openSync,readFileSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
export type OwnerProfile={displayName:string;jobTitle:string;email:string;phone:string};
export const emptyOwnerProfile=():OwnerProfile=>({displayName:'',jobTitle:'',email:'',phone:''});
const fields=['displayName','jobTitle','email','phone'] as const;
const validId=(id:string)=>/^[A-Za-z0-9_-]{1,63}$/.test(id);
export function parseOwnerProfile(raw:unknown):OwnerProfile{
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==fields.length||fields.some(k=>!Object.hasOwn(raw,k)))throw new Error('Invalid profile');
 const p=raw as OwnerProfile;
 for(const [k,max] of [['displayName',80],['jobTitle',80],['email',254],['phone',40]] as const){
  if(typeof p[k]!=='string'||p[k].length>max||/[\p{Cc}\p{Cf}]/u.test(p[k])||p[k]!==p[k].trim())throw new Error('Invalid profile field');
 }
 if(p.email&&!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(p.email))throw new Error('Invalid contact email');
 if(p.phone&&!/^[0-9+(). -]{3,40}$/.test(p.phone))throw new Error('Invalid contact phone');
 return {displayName:p.displayName,jobTitle:p.jobTitle,email:p.email,phone:p.phone};
}
export function ownerProfileForm(form:URLSearchParams){
 if([...form.keys()].some(k=>!fields.includes(k as typeof fields[number]))||fields.some(k=>form.getAll(k).length!==1))throw new Error('Invalid profile form');
 return parseOwnerProfile(Object.fromEntries(fields.map(k=>[k,form.get(k)!.trim()])));
}
export function createOwnerProfileStore(root:string,uid:number){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private profile directory required');};
 const path=(id:string)=>{check();if(!validId(id))throw new Error('Invalid profile identity');return join(root,id+'.json');};
 const read=(id:string):OwnerProfile=>{
  const dest=path(id);let fd:number;
  try{fd=openSync(dest,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return emptyOwnerProfile();throw e;}
  try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||(s.mode&0o7777)!==0o600||s.nlink!==1||s.size<1||s.size>4096)throw new Error('Invalid profile record');
   const r=JSON.parse(readFileSync(fd,'utf8'));if(!r||Object.keys(r).length!==3||r.version!==1||r.operatorId!==id)throw new Error('Invalid profile record');return parseOwnerProfile(r.profile);
  }finally{closeSync(fd);}
 };
 check();
 return {read,save(id:string,profile:OwnerProfile){
  const dest=path(id),value=parseOwnerProfile(profile);read(id);
  const tmp=join(root,'.profile-'+randomBytes(16).toString('hex'));
  const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{try{writeFileSync(fd,JSON.stringify({version:1,operatorId:id,profile:value})+'\n');fsyncSync(fd);}finally{closeSync(fd);}
   renameSync(tmp,dest);const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(dir);}finally{closeSync(dir);}
  }finally{try{unlinkSync(tmp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
  return value;
 }};
}
export type OwnerProfileStore=ReturnType<typeof createOwnerProfileStore>;
