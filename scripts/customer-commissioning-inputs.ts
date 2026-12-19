/** Operator-only input and lock handling for new customer commissioning. */
import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,readdirSync,realpathSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {isAbsolute,join} from 'node:path';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {validateStagedCustomerConfig} from '../src/lib/customer-config-package';
import type {MigrationEvidence} from '../src/lib/customer-first-admin';
export const commandEnv:NodeJS.ProcessEnv={NODE_ENV:'production',PATH:'/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C',LC_ALL:'C',PYTHONNOUSERSITE:'1'};
export function command(name:string,args:string[],timeout=30000){
 const r=spawnSync(name,args,{env:commandEnv,encoding:'utf8',timeout,maxBuffer:4*1024*1024});
 if(r.error||r.status!==0)throw new Error('Commissioning command refused');
 return r.stdout.trim();
}
export function privateDirectory(p:string){const s=lstatSync(p);if(!isAbsolute(p)||realpathSync(p)!==p||!s.isDirectory()||s.uid!==0||(s.mode&0o077)!==0)throw new Error('Canonical root-private directory required');}
export function privateRead(p:string,max:number){const fd=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||(s.mode&0o077)!==0||s.nlink!==1||s.size>max)throw new Error('Private regular file required');return readFileSync(fd);}finally{closeSync(fd);}}
export function loadCommissioningInputs(root:string){
 privateDirectory(root);
 const json=(name:string,max:number)=>JSON.parse(privateRead(join(root,name),max).toString('utf8')) as unknown;
 const plan=prepareCustomerInstallation(json('installation.json',8192),json('allocation-inventory.json',4194304)),a=plan.allocation;
 const packageRoot=join(root,'configuration-package');privateDirectory(packageRoot);
 const expected=['runtime-env.json','runtime.env','redis.acl','credential-key','redis.conf',a.app.service,a.redis.service,'package.json'];
 const actual=readdirSync(packageRoot);if(actual.length!==expected.length||!expected.every(n=>actual.includes(n)))throw new Error('Exact staged package required');
 const files=Object.fromEntries(expected.map(n=>[n,privateRead(join(packageRoot,n),65536)]));
 validateStagedCustomerConfig(plan,files);
 const env=JSON.parse(files['runtime-env.json'].toString('utf8')) as Record<string,string>;
 return {json,plan,files,env};
}
export function migrationEvidence(root:string):MigrationEvidence{
 const dir=join(root,'prisma/migrations');
 if(realpathSync(dir)!==dir)throw new Error('Canonical migration source required');
 return readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>{
  if(!/^[A-Za-z0-9_]+$/.test(e.name))throw new Error('Unexpected migration name');
  const file=join(dir,e.name,'migration.sql');if(realpathSync(file)!==file||!lstatSync(file).isFile())throw new Error('Canonical migration file required');
  return {name:e.name,checksum:createHash('sha256').update(readFileSync(file)).digest('hex')};
 }).sort((a,b)=>a.name.localeCompare(b.name));
}
export class DeploymentLockBusyError extends Error { constructor(){super("Deployment lock busy");this.name="DeploymentLockBusyError";} }
export async function withDeploymentLock<T>(fn:()=>Promise<T>){
 const fd=openSync('/run/lock/iassetspro-deploy.lock',constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||(s.mode&0o022)!==0||s.nlink!==1)throw new Error('Trusted deployment lock required');
  const lock=spawnSync('/usr/bin/flock',['-n','-E','75','3'],{stdio:['ignore','ignore','ignore',fd],env:commandEnv,timeout:5000});
  if(!lock.error&&lock.status===75)throw new DeploymentLockBusyError();
  if(lock.error||lock.status!==0)throw new Error('Deployment lock unavailable');
  return await fn();
 }finally{closeSync(fd);}
}
export function verifiedOperatorRelease(release:string){
 const cwd=realpathSync(process.cwd());
 if(command('/usr/bin/git',['-C',cwd,'rev-parse','HEAD'])!==release||command('/usr/bin/git',['-C',cwd,'status','--porcelain','--untracked-files=no']))throw new Error('Exact clean reviewed operator checkout required');
 return cwd;
}
