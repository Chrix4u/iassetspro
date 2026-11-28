import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {closeSync,constants,fsyncSync,lstatSync,openSync,readSync,realpathSync,renameSync,unlinkSync,writeFileSync,fstatSync} from 'node:fs';
import {isAbsolute,join,resolve,sep} from 'node:path';
import {credentialNames,providerKey,type SpecialistProvider} from './industrial-profiles';

export type CredentialProvider=Exclude<SpecialistProvider,'legacy'|'disabled'>;
export type CredentialStatus={provider:CredentialProvider;source:'vault'|'environment'|'legacy'|'missing'|'unavailable';configured:boolean;updatedAt:string|null};
export const credentialProviders=Object.keys(credentialNames) as CredentialProvider[];
type Legacy={provider:string;llmApiKey:string;imageApiKey?:string}|null|undefined;
const isMissing=(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='ENOENT';
const uid=()=>typeof process.getuid==='function'?process.getuid():undefined;
function safePath(path:string){
 if(!isAbsolute(path)||resolve(path)!==path||realpathSync(path)!==path)throw Error('Credential storage path is unsafe');
 const publicRoot=resolve(process.cwd(),'public');
 if(path===publicRoot||path.startsWith(publicRoot+sep))throw Error('Credential storage cannot be public');
}
function privateDirectory(path:string){
 safePath(path);const s=lstatSync(path);
 if(!s.isDirectory()||(s.mode&0o077)!==0||(uid()!==undefined&&s.uid!==uid()))throw Error('Credential directory must be private and owned by the application');
}
function boundedRead(path:string,max:number){
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||(s.mode&0o077)!==0||(uid()!==undefined&&s.uid!==uid())||s.size<=0||s.size>max)throw Error('Unsafe credential file');
  const bytes=Buffer.alloc(s.size);let offset=0;
  while(offset<bytes.length){const count=readSync(fd,bytes,offset,bytes.length-offset,null);if(!count)throw Error('Incomplete credential file');offset+=count;}
  const after=fstatSync(fd);
  if(after.size!==s.size||after.mtimeMs!==s.mtimeMs||after.ctimeMs!==s.ctimeMs)throw Error('Credential file changed during read');
  return bytes;
 }finally{closeSync(fd);}
}
function locations(){
 const root=process.env.IASSETSPRO_AI_CREDENTIAL_ROOT||'/var/lib/iassetspro/ai-credentials';
 const master=process.env.IASSETSPRO_AI_CREDENTIAL_MASTER_FILE||'/etc/lightworld/iassetspro-ai/credential-key';
 privateDirectory(root);safePath(master);privateDirectory(resolve(master,'..'));
 if(master===root||master.startsWith(root+sep))throw Error('Master key must be separate from the encrypted vault');
 const key=boundedRead(master,32);
 if(key.length!==32)throw Error('Invalid credential master key');
 return {root,key};
}
function fileName(provider:CredentialProvider){if(!credentialProviders.includes(provider))throw Error('Unsupported credential provider');return provider+'.json';}
export function validateCredential(raw:unknown){
 if(typeof raw!=='string'||! /^[\x21-\x7e]{12,4096}$/.test(raw)||raw.startsWith('****'))throw Error('Enter a valid API key without spaces or line breaks');
 return raw;
}
export function vaultReady(){try{const {key}=locations();key.fill(0);return true;}catch{return false;}}
function readVault(provider:CredentialProvider){
 const name=fileName(provider),root=process.env.IASSETSPRO_AI_CREDENTIAL_ROOT||'/var/lib/iassetspro/ai-credentials';
 // A missing installation is an unavailable vault, but not a broken legacy provider.
 let encrypted:Buffer;
 try{privateDirectory(root);encrypted=boundedRead(join(root,name),8192);}catch(e){if(isMissing(e))return null;throw e;}
 const {key}=locations();
 try{
  const item=JSON.parse(encrypted.toString('utf8'));
  if(item.version!==1||typeof item.updatedAt!=='string'||!Number.isFinite(Date.parse(item.updatedAt))||typeof item.iv!=='string'||typeof item.tag!=='string'||typeof item.ciphertext!=='string')throw Error('Invalid credential record');
  const iv=Buffer.from(item.iv,'base64'),tag=Buffer.from(item.tag,'base64'),ciphertext=Buffer.from(item.ciphertext,'base64');
  if(iv.length!==12||tag.length!==16||ciphertext.length<12||ciphertext.length>4096)throw Error('Invalid credential envelope');
  const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAAD(Buffer.from('iassetspro:ai-credential:v1:'+provider+':'+item.updatedAt));decipher.setAuthTag(tag);
  const clear=Buffer.concat([decipher.update(ciphertext),decipher.final()]);
  try{return {key:validateCredential(clear.toString('utf8')),updatedAt:item.updatedAt as string};}finally{clear.fill(0);}
 }finally{key.fill(0);}
}
export function saveVaultCredential(provider:CredentialProvider,raw:unknown){
 const secret=validateCredential(raw),name=fileName(provider),{root,key}=locations();
 const target=join(root,name),temp=join(root,'.'+provider+'-'+randomUUID()+'.tmp');
 const updatedAt=new Date().toISOString(),iv=randomBytes(12);
 let fd:number|undefined,written=false;
 try{
  const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from('iassetspro:ai-credential:v1:'+provider+':'+updatedAt));
  const ciphertext=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
  const record=JSON.stringify({version:1,updatedAt,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')});
  fd=openSync(temp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);written=true;
  writeFileSync(fd,record,'utf8');fsyncSync(fd);closeSync(fd);fd=undefined;
  renameSync(temp,target);written=false;
  const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY);try{fsyncSync(dir);}finally{closeSync(dir);}
  return updatedAt;
 }finally{if(fd!==undefined)closeSync(fd);if(written)try{unlinkSync(temp);}catch{}key.fill(0);}
}
function environmentKey(provider:CredentialProvider){
 const name=credentialNames[provider],key=name?process.env[name]?.trim()||'':'';
 return key.startsWith('****')?'':key;
}
export function resolveProviderKey(provider:SpecialistProvider,legacy?:Legacy,image=false){
 if(!credentialProviders.includes(provider as CredentialProvider))return '';
 const p=provider as CredentialProvider,env=environmentKey(p);if(env)return env;
 // Do not silently fall back if an existing encrypted record cannot be decrypted.
 const stored=readVault(p);if(stored)return stored.key;
 return providerKey(p,legacy,image);
}
export function credentialStatus(provider:CredentialProvider,legacy?:Legacy):CredentialStatus{
 try{
  if(environmentKey(provider))return {provider,source:'environment',configured:true,updatedAt:null};
  const stored=readVault(provider);if(stored)return {provider,source:'vault',configured:true,updatedAt:stored.updatedAt};
  if(providerKey(provider,legacy))return {provider,source:'legacy',configured:true,updatedAt:null};
  return {provider,source:'missing',configured:false,updatedAt:null};
 }catch{return {provider,source:'unavailable',configured:false,updatedAt:null};}
}
