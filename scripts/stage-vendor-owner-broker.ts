/** Root-local staging only. Read password/factor from stdin, never argv or logs. */
import {readSync} from 'node:fs';
import {readPrivateMfaFile} from '../src/lib/vendor-owner-mfa-store';
import {prepareIndependentBrokerEnrollment,activateIndependentBrokerEnrollment} from '../src/lib/vendor-owner-broker-enrollment';
function main(){
 const [mode,root,scope,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='prepare'&&scope||mode==='activate'&&scope===undefined))throw new Error('Explicit private root-local invocation required');
 const buffer=Buffer.alloc(4097);let n=0;
 try{
  while(n<buffer.length){const count=readSync(0,buffer,n,buffer.length-n,null);if(!count)break;n+=count;}
  if(n===buffer.length)throw new Error('Input too large');
  const values=buffer.subarray(0,n).toString('utf8').split('\0');
  if(mode==='prepare'){
   if(values.length!==2||values[0]!==values[1])throw new Error('Password confirmation mismatch');
   const reviewed=JSON.parse(readPrivateMfaFile(scope!,0,262144).toString('utf8'));
   console.log(JSON.stringify(prepareIndependentBrokerEnrollment(root,0,reviewed,values[0])));
  }else{
   if(values.length!==2)throw new Error('Password and authenticator proof required');
   console.log(JSON.stringify(activateIndependentBrokerEnrollment(root,0,values[0],values[1])));
  }
 }finally{buffer.fill(0);}
}
try{main();}catch{console.error('Independent broker enrollment refused or incomplete; preserve private staging for review.');process.exitCode=1;}
