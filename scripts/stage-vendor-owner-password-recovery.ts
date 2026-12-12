/** Stages a password reset candidate after separately authorized identity verification.
 * Does not install it, grant rights, alter MFA state, or reveal the credential in output.
 */
import {closeSync,constants,fsyncSync,lstatSync,openSync,realpathSync,writeFileSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {readPrivateMfaFile} from '../src/lib/vendor-owner-mfa-store';
import {prepareOwnerPasswordRecovery} from '../src/lib/vendor-owner-password-recovery';
function main(){
 const [root,operatorId,reference,...extra]=process.argv.slice(2),uid=process.getuid?.();
 if(uid!==0||!root||!operatorId||!reference||extra.length||!isAbsolute(root)||realpathSync(root)!==root)throw new Error('Private recovery staging directory required');
 const s=lstatSync(root);if(!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw new Error('Private recovery directory required');
 const p=prepareOwnerPasswordRecovery(readPrivateMfaFile(join(root,'operators.json'),uid,262144),operatorId,reference);
 for(const [name,bytes] of [['operators-candidate.json',p.bytes],['password-delivery.json',Buffer.from(JSON.stringify(p.delivery,null,2)+'\n')],['recovery-review.json',Buffer.from(JSON.stringify(p.review,null,2)+'\n')]] as const){
  const fd=openSync(join(root,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
 }
 const fd=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}
 console.log(JSON.stringify({status:'private_password_recovery_prepared_not_installed',...p.review}));
}
try{main();}catch{console.error('Password recovery staging refused or incomplete; preserve private material for review.');process.exitCode=1;}
