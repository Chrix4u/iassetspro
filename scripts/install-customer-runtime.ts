/** New customer runtime installation only; no systemd start, enable, DNS, database or license operation. */
import {spawnSync} from 'node:child_process';
import {closeSync,constants,fchmodSync,fchownSync,fsyncSync,fstatSync,lstatSync,openSync,readFileSync,readdirSync,realpathSync,statfsSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {hostReservationProbe,parseListeningPorts} from '../src/lib/customer-host-reservation';
import {executeRuntimeInstallation,type RuntimeInstallOperations} from '../src/lib/customer-runtime-installation';
const env:NodeJS.ProcessEnv={NODE_ENV:'production',PATH:'/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C',LC_ALL:'C',PYTHONNOUSERSITE:'1'};
function run(command:string,args:string[],timeout=30000){
 const r=spawnSync(command,args,{env,encoding:'utf8',timeout,maxBuffer:4*1024*1024});
 if(r.error||r.status!==0)throw new Error('Private installation command refused');
 return r.stdout.trim();
}
function ids(name:string,group=name){
 const p=run('/usr/bin/getent',['passwd',name]).split(':'),g=run('/usr/bin/getent',['group',group]).split(':');
 const uid=Number(p[2]),gid=Number(g[2]);
 if(p.length!==7||g.length!==4||p[0]!==name||g[0]!==group||!Number.isSafeInteger(uid)||uid<0||!Number.isSafeInteger(gid)||gid<0||((name==='root')!==(uid===0))||((group==='root')!==(gid===0)))throw new Error('Unexpected account identity');
 return {uid,gid,primary:Number(p[3]),home:p[5],shell:p[6],members:g[3]};
}
function absent(path:string){try{lstatSync(path);return false;}catch(e){return (e as NodeJS.ErrnoException).code==='ENOENT';}}
function syncDir(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
function privateDirectory(path:string){const s=lstatSync(path);if(!s.isDirectory()||s.uid!==0||(s.mode&0o077)!==0||realpathSync(path)!==path)throw new Error('Canonical private directory required');}
function privateFile(path:string,max:number){const s=lstatSync(path);if(!s.isFile()||s.uid!==0||(s.mode&0o077)!==0||s.nlink!==1||s.size>max)throw new Error('Private regular file required');}
function read(path:string,max:number){privateFile(path,max);const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||(s.mode&0o077)!==0||s.nlink!==1||s.size>max)throw new Error('Private file required');return readFileSync(fd);}finally{closeSync(fd);}}
function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private root invocation required');
 privateDirectory(root);
 const json=(name:string,max:number)=>JSON.parse(read(join(root,name),max).toString('utf8')) as unknown;
 const plan=prepareCustomerInstallation(json('installation.json',8192),json('allocation-inventory.json',4194304)),a=plan.allocation;
 const policy=json('runtime-installation-policy.json',8192) as {artifactSha256?:unknown;minimumFreeBytes?:unknown};
 if(!policy||Object.keys(policy).length!==2||typeof policy.artifactSha256!=='string'||! /^[a-f0-9]{64}$/.test(policy.artifactSha256)||typeof policy.minimumFreeBytes!=='number'||!Number.isSafeInteger(policy.minimumFreeBytes)||policy.minimumFreeBytes<1)throw new Error('Reviewed artifact and capacity policy required');
 const minimum=policy.minimumFreeBytes,sha=policy.artifactSha256,packageRoot=join(root,'configuration-package');
 privateDirectory(packageRoot);
 const expected=['runtime-env.json','runtime.env','redis.acl','credential-key','redis.conf',a.app.service,a.redis.service,'package.json'];
 const actual=readdirSync(packageRoot);
 if(actual.length!==expected.length||!expected.every(n=>actual.includes(n)))throw new Error('Exact staged package required');
 const files=Object.fromEntries(expected.map(n=>[n,read(join(packageRoot,n),65536)]));
 const archive=join(root,'iassetspro-release-'+a.release+'.tar.gz'),manifest=archive+'.sha256';
 privateFile(archive,2*1024**3);privateFile(manifest,4096);
 const script=(name:string)=>fileURLToPath(new URL(name,import.meta.url));
 const ops:RuntimeInstallOperations={
  verifyAccount(account){
   const i=ids(account.name),groups=run('/usr/bin/id',['-G',account.name]).split(/\s+/),status=run('/usr/bin/passwd',['-S',account.name]).split(/\s+/);
   const running=run('/usr/bin/ps',['-eo','uid=']).split(/\s+/).includes(String(i.uid));
   return i.uid>0&&i.gid>0&&i.primary===i.gid&&!i.members&&i.home===account.home&&i.shell===account.shell&&groups.length===1&&Number(groups[0])===i.gid&&status[0]===account.name&&['L','LK'].includes(status[1])&&!running&&run('/usr/bin/getent',['passwd',String(i.uid)]).split(':')[0]===account.name;
  },
  verifyDirectory(d){const s=lstatSync(d.path),i=ids(d.owner,d.group);return realpathSync(d.path)===d.path&&s.isDirectory()&&!s.isSymbolicLink()&&s.uid===i.uid&&s.gid===i.gid&&(s.mode&0o7777)===d.mode;},
  verifySafeParent:p=>hostReservationProbe.path(p)==='present',
  absent,
  portsClear(){
   const ports=parseListeningPorts(run('/usr/sbin/ss',['-H','-ltn']));
   const app=ids(a.app.user),redis=ids(a.redis.user);
   if(app.uid===redis.uid||app.gid===redis.gid||ports.has(a.app.port)||ports.has(a.redis.port)||!ports.has(a.bootstrap.port))return false;
   for(const unit of [a.app.service,a.redis.service])if(run('/usr/bin/systemctl',['show','--property=LoadState','--value',unit])!=='not-found')return false;
   for(const dir of [a.app.runtimeRoot+'/releases',a.storage.dataRoot,a.storage.configRoot]){
    const st=statfsSync(dir,{bigint:true});if(st.bavail*st.bsize<BigInt(minimum))return false;
   }
   const storageLeaves=[a.storage.uploads,a.storage.objects,a.storage.cad,a.storage.aiVault,a.storage.redis];
   if(storageLeaves.some(p=>readdirSync(p).length!==0)||readdirSync(a.storage.dataRoot).length!==storageLeaves.length)return false;
   return readdirSync(a.app.runtimeRoot+'/releases').length===0&&readdirSync(a.app.runtimeRoot).join(',')==='releases'&&readdirSync(a.storage.configRoot).join(',')==='ai-master'&&readdirSync(dirname(a.storage.aiMaster)).length===0;
  },
  verifyArtifact:()=>run('/usr/bin/python3',[script('verify_runtime_archive.py'),archive,manifest,a.release,'--customer-clean'],180000),
  installArtifact(directory,checksum){
   if(run('/usr/bin/python3',[script('extract_customer_runtime.py'),archive,manifest,a.release,checksum,directory],240000)!==checksum)throw new Error('Verified artifact extraction failed');
   syncDir(dirname(directory));
  },
  installFile(file,contents){
   if(realpathSync(dirname(file.path))!==dirname(file.path))throw new Error('Unsafe installation parent');
   const i=ids(file.owner,file.group),fd=openSync(file.path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
   try{writeFileSync(fd,contents);fchownSync(fd,i.uid,i.gid);fchmodSync(fd,file.mode);fsyncSync(fd);const s=fstatSync(fd);if(s.uid!==i.uid||s.gid!==i.gid||(s.mode&0o7777)!==file.mode)throw new Error('Installed file metadata mismatch');}finally{closeSync(fd);}
   syncDir(dirname(file.path));
  },
  linkCurrent(link,target){symlinkSync(target,link);if(realpathSync(link)!==target)throw new Error('Installed release identity mismatch');syncDir(dirname(link));},
 };
 const fd=openSync('/run/lock/iassetspro-deploy.lock',constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||(s.mode&0o022)!==0||s.nlink!==1)throw new Error('Trusted shared deployment lock required');
  const lock=spawnSync('/usr/bin/flock',['-n','3'],{stdio:['ignore','ignore','ignore',fd],env,timeout:5000});
  if(lock.error||lock.status!==0)throw new Error('Deployment lock unavailable');
  const result=executeRuntimeInstallation(plan,files,sha,minimum,mode as '--preview'|'--apply',ops,digest);
  console.log(JSON.stringify(result,null,2));
 }finally{closeSync(fd);}
}
try{main();}catch{console.error('Runtime installation refused or incomplete. Inspect private evidence; no automatic retry or service startup.');process.exitCode=1;}
