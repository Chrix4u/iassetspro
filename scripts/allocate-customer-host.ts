/** Root-only new customer host allocation under the shared iAssetsPro deployment lock. */
import {spawnSync} from 'node:child_process';
import {chmodSync,chownSync,closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join} from 'node:path';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {hostReservationProbe} from '../src/lib/customer-host-reservation';
import {executeHostAllocation,type HostAllocationOperations,type HostAccount} from '../src/lib/customer-host-allocation';
const env:NodeJS.ProcessEnv={NODE_ENV:'production',PATH:'/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C',LC_ALL:'C'};
function run(command:string,args:string[]){
 const r=spawnSync(command,args,{env,encoding:'utf8',timeout:30000,maxBuffer:65536});
 if(r.error||r.status!==0)throw new Error('Host command failed');
 return r.stdout.trim();
}
function accountIds(name:string){
 const p=run('/usr/bin/getent',['passwd',name]).split(':'),g=run('/usr/bin/getent',['group',name]).split(':');
 const uid=Number(p[2]),gid=Number(p[3]);
 if(p.length!==7||g.length!==4||p[0]!==name||g[0]!==name||!Number.isSafeInteger(uid)||uid<1||!Number.isSafeInteger(gid)||gid<1||Number(g[2])!==gid||g[3]!=='')throw new Error('Dedicated account identity required');
 return {uid,gid,home:p[5],shell:p[6]};
}
function verifyAccount(a:HostAccount){
 const ids=accountIds(a.name);
 const groups=run('/usr/bin/id',['-G',a.name]).split(/\s+/);
 const status=run('/usr/bin/passwd',['-S',a.name]).split(/\s+/);
 return ids.home===a.home&&ids.shell===a.shell&&groups.length===1&&Number(groups[0])===ids.gid&&status[0]===a.name&&['L','LK'].includes(status[1]);
}
const ops:HostAllocationOperations={
 probe:hostReservationProbe,
 createAccount(a){
  run('/usr/sbin/groupadd',['--system',a.name]);
  run('/usr/sbin/useradd',['--system','--no-create-home','--gid',a.name,'--home-dir',a.home,'--shell',a.shell,a.name]);
 },
 verifyAccount,
 createDirectory(d){
  if(hostReservationProbe.path(dirname(d.path))!=='present'||hostReservationProbe.path(d.path)!=='absent')throw new Error('Unsafe or occupied path');
  mkdirSync(d.path,{mode:0o700});
  const ids=d.owner==='root'&&d.group==='root'?{uid:0,gid:0}:accountIds(d.owner);
  if(d.group!==d.owner)throw new Error('Unexpected group');
  chownSync(d.path,ids.uid,ids.gid);
  chmodSync(d.path,d.mode);
 },
 verifyDirectory(d){
  const s=lstatSync(d.path),ids=d.owner==='root'&&d.group==='root'?{uid:0,gid:0}:accountIds(d.owner);
  return s.isDirectory()&&!s.isSymbolicLink()&&s.uid===ids.uid&&s.gid===ids.gid&&(s.mode&0o7777)===d.mode;
 },
};
function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private root invocation required');
 const s=lstatSync(root);if(!s.isDirectory()||s.uid!==0||(s.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private directory required');
 const read=(name:string,max:number)=>{const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const f=fstatSync(fd);if(!f.isFile()||f.uid!==0||(f.mode&0o077)!==0||f.size>max)throw new Error('Private regular file required');return JSON.parse(readFileSync(fd,'utf8')) as unknown;}finally{closeSync(fd);}};
 const plan=prepareCustomerInstallation(read('installation.json',8192),read('allocation-inventory.json',4194304));
 const policy=read('host-capacity-policy.json',8192) as {minimumFreeBytes?:unknown};
 if(!policy||Object.keys(policy).length!==1||typeof policy.minimumFreeBytes!=='number')throw new Error('Reviewed capacity policy required');
 const fd=openSync('/run/lock/iassetspro-deploy.lock',constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const f=fstatSync(fd);if(!f.isFile()||f.uid!==0||(f.mode&0o022)!==0||f.nlink!==1)throw new Error('Trusted shared lock required');
  const lock=spawnSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','ignore','ignore',fd],env,timeout:5000});
  if(lock.error||lock.status!==0)throw new Error('Deployment lock unavailable');
  console.log(JSON.stringify(executeHostAllocation(plan,policy.minimumFreeBytes,mode as '--preview'|'--apply',ops,digest),null,2));
 }finally{closeSync(fd);}
}
try{main();}catch{console.error('Host allocation refused or incomplete. Inspect reservations and private evidence manually; no automatic retry.');process.exitCode=1;}
