/** Offline operator reservation proposal, no host changes or credentials emitted. */
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {checkCustomerHostReservation} from '../src/lib/customer-host-reservation';
import {renderCustomerInstallationUnits} from '../src/lib/customer-installation-units';
import {prepareCustomerInstallation,validateCustomerRuntimeEnvironment} from '../src/lib/customer-installation-plan';
function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||extra.length||!(mode==='--plan'&&!digest||(mode==='--check-config'||mode==='--render-units'||mode==='--check-host')&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private operator invocation required');
 const s=lstatSync(root);if(!s.isDirectory()||s.uid!==0||(s.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Canonical private directory required');
 const read=(file:string,max:number)=>{const fd=openSync(join(root,file),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const f=fstatSync(fd);if(!f.isFile()||f.uid!==0||(f.mode&0o077)!==0||f.size>max)throw new Error('Private regular file required');return JSON.parse(readFileSync(fd,'utf8')) as unknown;}finally{closeSync(fd);}};
 const plan=prepareCustomerInstallation(read('installation.json',8192),read('allocation-inventory.json',4194304));
 if(mode==='--plan'){console.log(JSON.stringify(plan,null,2));return;}
 if(plan.digest!==digest)throw new Error('Reviewed allocation changed');
 if(mode==='--check-host'){const policy=read('host-capacity-policy.json',8192) as {minimumFreeBytes?:unknown};if(!policy||Object.keys(policy).length!==1||typeof policy.minimumFreeBytes!=='number')throw new Error('Reviewed capacity policy required');const result=checkCustomerHostReservation(plan,policy.minimumFreeBytes);console.log(JSON.stringify(result,null,2));if(result.status!=='local_host_checks_clear')process.exitCode=1;return;}
 if(mode==='--render-units'){console.log(JSON.stringify(renderCustomerInstallationUnits(plan),null,2));return;}
 const env=read('runtime-env.json',65536);if(!env||typeof env!=='object'||Array.isArray(env)||!Object.values(env).every(v=>typeof v==='string'))throw new Error('Private environment map required');
 const report=validateCustomerRuntimeEnvironment(plan,env as Record<string,string>);console.log(JSON.stringify(report,null,2));if(report.errors.length)process.exitCode=1;
}
try{main();}catch{console.error('Installation preflight refused: verify private request, inventory, reviewed digest and configuration.');process.exitCode=1;}
