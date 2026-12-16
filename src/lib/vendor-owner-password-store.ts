/** Optional credential-only override, separate from the immutable authority registry. */
import {createHash,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {closeSync,constants,fsyncSync,lstatSync,mkdirSync,openSync,realpathSync,renameSync,rmdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {readPrivateMfaFile} from './vendor-owner-mfa-store';
import type {VendorConsoleOperator} from './vendor-console-operators';
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const hex=(v:unknown,n:number):v is string=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const validId=(v:string)=>/^[A-Za-z0-9_-]{1,63}$/.test(v);
type Override={version:1;operatorId:string;baselineHash:string;salt:string;verifier:string};
export function initialOwnerPasswordState(o:VendorConsoleOperator){if(!o.passwordManagement||!validId(o.id)||!hex(o.tokenHash,64))throw new Error("Reviewed password management policy required");return {version:1,operatorId:o.id,baselineHash:o.tokenHash,salt:"",verifier:""};}
export function validNewOwnerPassword(v:unknown,minimum:8|16=16):v is string{
 return typeof v==='string'&&v.length>=minimum&&v.length<=128&&Buffer.byteLength(v,'utf8')<=256&&!/[\x00-\x1f\x7f]/.test(v)&&v.trim()===v&&new Set(v).size>=8;
}
const derive=(password:string,salt:string)=>scryptSync(password,Buffer.from(salt,'hex'),32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
export function verifyOwnerPassword(operator:VendorConsoleOperator,password:string,minimum:8|16=16):boolean{
 if(typeof password!=='string'||password.length>128||Buffer.byteLength(password,'utf8')>256)return false;
 if(operator.passwordVerifier){
  if(minimum===8&&!operator.mfaGeneration||!validNewOwnerPassword(password,minimum))return false;
  const {salt,verifier}=operator.passwordVerifier;
  return timingSafeEqual(derive(password,salt),Buffer.from(verifier,'hex'));
 }
 return hex(password,64)&&timingSafeEqual(Buffer.from(hash(password),'hex'),Buffer.from(operator.tokenHash,'hex'));
}
export function createOwnerPasswordStore(root:string,uid:number,baseOperators:()=>VendorConsoleOperator[],minimum:8|16=16){
 const check=()=>{const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private password directory required');};
 const sync=()=>{const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}};
 const read=(o:VendorConsoleOperator):Override|null=>{
  if(!o.passwordManagement)return null;
  check();if(!validId(o.id))throw new Error('Invalid operator identity');
  const path=join(root,o.id+'.json');try{lstatSync(path);}catch(e){throw e;}
  const raw=JSON.parse(readPrivateMfaFile(path,uid,4096).toString('utf8'));
  if(!raw||Object.keys(raw).length!==5||raw.version!==1||raw.operatorId!==o.id||!hex(raw.baselineHash,64)||!((raw.salt===''&&raw.verifier==='')||(hex(raw.salt,32)&&hex(raw.verifier,64))))throw new Error('Invalid password override');
  if(raw.baselineHash!==o.tokenHash)throw new Error('Password state baseline changed; authorized recovery required');
  return raw;
 };
 const effective=(o:VendorConsoleOperator):VendorConsoleOperator=>{const r=read(o);return r&&r.salt?{...o,tokenHash:hash(JSON.stringify(r)),passwordVerifier:{salt:r.salt,verifier:r.verifier}}:o;};
 check();
 return {
  operators(){return baseOperators().map(effective);},
  rotate(expected:VendorConsoleOperator,password:string,authorize:()=>boolean):boolean{
   if(!expected.passwordManagement||!validId(expected.id)||minimum===8&&!expected.mfaGeneration||!validNewOwnerPassword(password,minimum))return false;
   check();const lock=join(root,'.lock-'+expected.id);
   try{mkdirSync(lock,{mode:0o700});}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')return false;throw e;}
   try{
    const base=baseOperators().find(o=>o.id===expected.id);if(!base)return false;
    const current=effective(base);
    if(JSON.stringify(current)!==JSON.stringify(expected)||verifyOwnerPassword(current,password,minimum))return false;
    if(!authorize())return false;
    const salt=randomBytes(16).toString('hex'),r:Override={version:1,operatorId:base.id,baselineHash:base.tokenHash,salt,verifier:derive(password,salt).toString('hex')};
    if(JSON.stringify(baseOperators().find(o=>o.id===expected.id))!==JSON.stringify(base))throw new Error('Registry changed during password rotation');
    const tmp=join(root,'.pending-'+randomBytes(16).toString('hex')),dest=join(root,base.id+'.json');
    const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    try{try{writeFileSync(fd,JSON.stringify(r)+'\n');fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,dest);sync();}
    finally{try{unlinkSync(tmp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
    return true;
   }finally{rmdirSync(lock);sync();}
  }
 };
}
export type OwnerPasswordStore=ReturnType<typeof createOwnerPasswordStore>;
