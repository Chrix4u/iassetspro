/** Offline independent broker enrollment. No live configuration or portal credential reads. */
import {createHash,generateKeyPairSync,randomBytes} from 'node:crypto';
import {closeSync,constants,fsyncSync,lstatSync,mkdirSync,openSync,readdirSync,realpathSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {parseConsoleOperators} from './vendor-console-operators';
import {createOwnerPasswordStore,initialOwnerPasswordState,validNewOwnerPassword,verifyOwnerPassword} from './vendor-owner-password-store';
import {createOwnerMfaStore,prepareOwnerMfaEnrollment,readPrivateMfaFile} from './vendor-owner-mfa-store';
import {brokerCredentialRevision} from './vendor-owner-broker';
import {parseOwnerAuthorizationPolicy} from './vendor-owner-authorization';
const id=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,63}$/.test(s);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function check(root:string,uid:number){
 const s=lstatSync(root);if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Canonical private staging directory required');
}
function sync(root:string){const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
function write(root:string,name:string,data:Buffer|string){const fd=openSync(join(root,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}sync(root);}
function json(root:string,name:string,value:unknown){write(root,name,JSON.stringify(value,null,2)+'\n');}
export function parseBrokerEnrollmentScope(raw:unknown){
 if(!record(raw)||Object.keys(raw).length!==3||raw.version!==1||!id(raw.ownerId)||!record(raw.customers)||!Object.keys(raw.customers).length||Object.keys(raw.customers).length>1000||!Object.entries(raw.customers).every(([k,v])=>id(k)&&id(v)))throw new Error('Explicit reviewed owner and customer actor mapping required');
 return {ownerId:raw.ownerId,customers:raw.customers as Record<string,string>};
}
export function prepareIndependentBrokerEnrollment(root:string,uid:number,scope:unknown,password:string){
 check(root,uid);if(readdirSync(root).length!==0||!validNewOwnerPassword(password,8))throw new Error('Empty staging directory and valid independent password required');
 const s=parseBrokerEnrollmentScope(scope),key=randomBytes(32),mfa=prepareOwnerMfaEnrollment(s.ownerId,key),pair=generateKeyPairSync('ed25519');
 const base={id:s.ownerId,tokenHash:createHash('sha256').update(randomBytes(32)).digest('hex'),customers:Object.keys(s.customers),requesterActors:s.customers,passwordManagement:true,mfaGeneration:mfa.generation};
 const registry={version:1,operators:[base]},operators=()=>parseConsoleOperators(registry);
 try{
  for(const name of ['passwords','mfa'])mkdirSync(join(root,name),{mode:0o700});
  sync(root);json(root,'operators.json',registry);
  json(join(root,'passwords'),s.ownerId+'.json',initialOwnerPasswordState(operators()[0]));
  const passwords=createOwnerPasswordStore(join(root,'passwords'),uid,operators,8);
  if(!passwords.rotate(operators()[0],password,()=>true))throw new Error('Independent password enrollment failed');
  write(root,'mfa-master.key',key);write(join(root,'mfa'),s.ownerId+'.json',mfa.stateBytes);
  write(root,'broker-signing.key',pair.privateKey.export({type:'pkcs8',format:'der'}));
  const policy={version:1,brokerId:'iassetspro-owner-broker',publicKey:pair.publicKey.export({type:'spki',format:'der'}).toString('base64'),revision:randomBytes(32).toString('hex'),ownerId:s.ownerId,credentialRevision:brokerCredentialRevision(passwords.operators()[0]),customers:s.customers};
  parseOwnerAuthorizationPolicy(policy);json(root,'policy.json',policy);
  json(root,'https-proxy.json',{host:'iassetsproauth.lightworldtech.com',token:randomBytes(32).toString('hex')});
  json(root,'enrollment-delivery.json',{...mfa.delivery,issuer:'iAssetsPro License Authorization'});
  return {status:'pending_private_enrollment' as const,ownerId:s.ownerId};
 }finally{key.fill(0);}
}
export function activateIndependentBrokerEnrollment(root:string,uid:number,password:string,factor:string,now=Date.now()){
 check(root,uid);const read=(name:string)=>JSON.parse(readPrivateMfaFile(join(root,name),uid,262144).toString('utf8')) as unknown;
 const policy=parseOwnerAuthorizationPolicy(read('policy.json')),passwords=createOwnerPasswordStore(join(root,'passwords'),uid,()=>parseConsoleOperators(read('operators.json')),8);
 const operators=passwords.operators(),operator=operators[0];if(operators.length!==1||operator.id!==policy.ownerId||brokerCredentialRevision(operator)!==policy.credentialRevision||!verifyOwnerPassword(operator,password,8))throw new Error('Independent owner verification failed');
 const key=readPrivateMfaFile(join(root,'mfa-master.key'),uid,32);
 try{
  const store=createOwnerMfaStore(join(root,'mfa'),uid,key);
  if(!store.verify(operator.id,operator.mfaGeneration!,'enroll',factor,now))throw new Error('Independent authenticator activation failed');
  return {status:'active_private_enrollment_not_installed' as const,ownerId:operator.id};
 }finally{key.fill(0);}
}
