/** Root-only private config staging for a newly reviewed customer allocation. */
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {stageCustomerConfigPackage} from '../src/lib/customer-config-package';
function main(){
 const [root,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||!digest||!/^[a-f0-9]{64}$/.test(digest)||extra.length)throw new Error('Private operator invocation required');
 const s=lstatSync(root);if(!s.isDirectory()||s.uid!==0||(s.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private directory required');
 const read=(name:string,max:number)=>{const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const f=fstatSync(fd);if(!f.isFile()||f.uid!==0||(f.mode&0o077)!==0||f.size>max)throw new Error('Private regular file required');return JSON.parse(readFileSync(fd,'utf8')) as unknown;}finally{closeSync(fd);}};
 const plan=prepareCustomerInstallation(read('installation.json',8192),read('allocation-inventory.json',4194304));
 console.log(JSON.stringify(stageCustomerConfigPackage(plan,digest,root,0),null,2));
}
try{main();}catch{console.error('Configuration staging refused or incomplete. Inspect private directory; never regenerate an existing package.');process.exitCode=1;}
