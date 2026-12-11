/** Prepare private enrollment material offline; never updates the running console or registry. */
import {closeSync,constants,fsyncSync,lstatSync,openSync,realpathSync,writeFileSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {prepareOwnerMfaEnrollment,readPrivateMfaFile} from '../src/lib/vendor-owner-mfa-store';
function main(){
 const [root,operatorId,...extra]=process.argv.slice(2),uid=process.getuid?.();
 if(uid!==0||!root||!operatorId||extra.length||!isAbsolute(root)||realpathSync(root)!==root)throw new Error('Private reviewed staging directory required');
 const s=lstatSync(root);if(!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private directory required');
 const key=readPrivateMfaFile(join(root,'mfa-master.key'),uid,32);
 try{
  const p=prepareOwnerMfaEnrollment(operatorId,key);
  for(const [name,bytes] of [['state.json',p.stateBytes],['enrollment-delivery.json',Buffer.from(JSON.stringify(p.delivery,null,2)+'\n')]] as const){
   const fd=openSync(join(root,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
  }
  const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}
  console.log(JSON.stringify({status:'private_enrollment_prepared_not_installed',operatorId,generation:p.generation}));
 }finally{key.fill(0);}
}
try{main();}catch{console.error('MFA enrollment staging refused or incomplete; preserve private material for review.');process.exitCode=1;}
