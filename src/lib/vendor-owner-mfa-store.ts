/** Private encrypted owner MFA state. A registry generation pins the enrolled identity.
 * No password reset or privilege change is performed by this store.
 */
import {createCipheriv,createDecipheriv,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {closeSync,constants,fsyncSync,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync,renameSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {generateOwnerTotpSecret,matchOwnerTotp} from './vendor-owner-totp';
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,63}$/.test(v);
const generation=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const digest=(v:string)=>createHash('sha256').update(v,'ascii').digest('hex');
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
type State={version:1;operatorId:string;generation:string;status:'pending'|'active';secret:string;lastCounter:number|null;recoveryHashes:string[]};
export type OwnerMfaMode='login'|'enroll'|'recover';
function validateIdentity(operatorId:string,epoch:string){if(!id(operatorId)||!generation(epoch))throw new Error('Invalid owner MFA identity');}
function validateKey(key:Buffer){if(!Buffer.isBuffer(key)||key.length!==32||new Set(key).size<8)throw new Error('Private MFA master key required');}
function validateState(raw:unknown,operatorId:string,epoch:string):State{
 if(!record(raw)||!exact(raw,['version','operatorId','generation','status','secret','lastCounter','recoveryHashes'])||raw.version!==1||raw.operatorId!==operatorId||raw.generation!==epoch||!(raw.status==='pending'||raw.status==='active')||typeof raw.secret!=='string'||! /^[A-Z2-7]{32}$/.test(raw.secret)||!(raw.lastCounter===null||typeof raw.lastCounter==='number'&&Number.isSafeInteger(raw.lastCounter)&&raw.lastCounter>=0)||raw.status==='pending'&&raw.lastCounter!==null||raw.status==='active'&&raw.lastCounter===null||!Array.isArray(raw.recoveryHashes)||raw.recoveryHashes.length>10||raw.recoveryHashes.some(x=>typeof x!=='string'||! /^[a-f0-9]{64}$/.test(x))||new Set(raw.recoveryHashes).size!==raw.recoveryHashes.length)throw new Error('Invalid encrypted MFA state');
 return raw as State;
}
const aad=(operatorId:string,epoch:string)=>Buffer.from('iassetspro-owner-mfa-v1\n'+operatorId+'\n'+epoch,'utf8');
function seal(state:State,key:Buffer):Buffer{
 validateKey(key);validateState(state,state.operatorId,state.generation);
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad(state.operatorId,state.generation));
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(state),'utf8'),cipher.final()]);
 return Buffer.from(JSON.stringify({version:1,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:ciphertext.toString('hex')})+'\n');
}
function unseal(bytes:Buffer,key:Buffer,operatorId:string,epoch:string):State{
 validateIdentity(operatorId,epoch);validateKey(key);
 const raw:unknown=JSON.parse(bytes.toString('utf8'));
 if(!record(raw)||!exact(raw,['version','iv','tag','ciphertext'])||raw.version!==1||typeof raw.iv!=='string'||! /^[a-f0-9]{24}$/.test(raw.iv)||typeof raw.tag!=='string'||! /^[a-f0-9]{32}$/.test(raw.tag)||typeof raw.ciphertext!=='string'||! /^(?:[a-f0-9]{2}){1,4096}$/.test(raw.ciphertext))throw new Error('Invalid encrypted MFA envelope');
 const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(raw.iv,'hex'));decipher.setAAD(aad(operatorId,epoch));decipher.setAuthTag(Buffer.from(raw.tag,'hex'));
 const clear=Buffer.concat([decipher.update(Buffer.from(raw.ciphertext,'hex')),decipher.final()]);
 try{return validateState(JSON.parse(clear.toString('utf8')),operatorId,epoch);}finally{clear.fill(0);}
}
/** Offline, create-only staging; delivery contains secrets and must remain private. */
export function prepareOwnerMfaEnrollment(operatorId:string,key:Buffer){
 const epoch=randomBytes(16).toString('hex');validateIdentity(operatorId,epoch);validateKey(key);
 const secret=generateOwnerTotpSecret(),codes=Array.from({length:10},()=>randomBytes(16).toString('hex'));
 const state:State={version:1,operatorId,generation:epoch,status:'pending',secret,lastCounter:null,recoveryHashes:codes.map(digest)};
 return {generation:epoch,stateBytes:seal(state,key),delivery:{version:1,operatorId,generation:epoch,secret,recoveryCodes:codes,issuer:'iAssetsPro Super Admin',algorithm:'SHA1',digits:6,period:30}};
}
export function readPrivateMfaFile(path:string,uid:number,max:number):Buffer{
 if(!isAbsolute(path)||realpathSync(path)!==path)throw new Error('Private canonical MFA file required');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||(s.mode&0o7777)!==0o600||s.nlink!==1||s.size<1||s.size>max)throw new Error('Private MFA file required');return readFileSync(fd);}finally{closeSync(fd);}
}
export function createOwnerMfaStore(root:string,uid:number,key:Buffer){
 validateKey(key);
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private canonical MFA directory required');};
 const read=(operatorId:string,epoch:string)=>{validateIdentity(operatorId,epoch);check();return unseal(readPrivateMfaFile(join(root,operatorId+'.json'),uid,16384),key,operatorId,epoch);};
 const syncDir=()=>{const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}};
 const save=(state:State)=>{
  const dest=join(root,state.operatorId+'.json'),tmp=join(root,'.pending-'+randomBytes(16).toString('hex'));
  const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{try{writeFileSync(fd,seal(state,key));fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,dest);syncDir();}
  finally{try{unlinkSync(tmp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
 };
 check();
 return {
  status(operatorId:string,epoch:string){const state=read(operatorId,epoch);return {status:state.status,recoveryRemaining:state.recoveryHashes.length};},
  verify(operatorId:string,epoch:string,mode:OwnerMfaMode,code:unknown,now=Date.now()):boolean{
   validateIdentity(operatorId,epoch);check();
   if(!['login','enroll','recover'].includes(mode))return false;
   if(typeof code!=='string'||!(mode==='recover'?/^[a-f0-9]{32}$/:/^[0-9]{6}$/).test(code))return false;
   const lock=join(root,'.lock-'+operatorId);
   // Atomic interprocess lock. A crash leaves an operator-review hold, not an automatic reset.
   try{mkdirSync(lock,{mode:0o700});}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')return false;throw e;}
   try{
    const state=read(operatorId,epoch);
    if(mode==='enroll'?state.status!=='pending':state.status!=='active')return false;
    if(mode==='recover'){
     const candidate=Buffer.from(digest(code),'hex');let matched=-1;
     state.recoveryHashes.forEach((h,i)=>{if(timingSafeEqual(candidate,Buffer.from(h,'hex')))matched=i;});
     if(matched<0)return false;
     state.recoveryHashes.splice(matched,1);
    }else{
     const counter=matchOwnerTotp(state.secret,code,now,state.lastCounter);if(counter===null)return false;
     state.lastCounter=counter;state.status='active';
    }
    save(state);return true;
   }finally{rmdirSync(lock);syncDir();}
  },
 };
}
export type OwnerMfaStore=ReturnType<typeof createOwnerMfaStore>;
