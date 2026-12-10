/** Root-only reviewed publication of an append-only canonical commercial journal. */
import {spawnSync} from 'node:child_process';
import {constants,openSync,closeSync,fsyncSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {privateDirectory,privateRead,withDeploymentLock,commandEnv} from './customer-commissioning-inputs';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {reviewCommercialPublication} from '../src/lib/vendor-commercial-publication';
const root='/var/lib/iassetspro-commercial-owner',history=join(root,'commercial-history');
const limit=16*1024*1024;
// The console directory belongs to its non-root account. Never follow its paths as root.
const worker=String.raw`import os,sys,stat,hashlib,uuid
d=os.open('/var/lib/iassetspro-vendor-console',os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
try:
 s=os.fstat(d)
 assert s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)==0o700
 def read(n,limit):
  f=os.open(n,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=d)
  try:
   s=os.fstat(f)
   assert stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o600 and s.st_size<=limit
   with os.fdopen(os.dup(f),'rb') as stream: data=stream.read(limit+1)
   assert len(data)==s.st_size
   return data
  finally:os.close(f)
 def digest(b):return hashlib.sha256(b).hexdigest()
 if sys.argv[1]=='read-registry':sys.stdout.buffer.write(read('registry.json',262144))
 elif sys.argv[1]=='read-journal':sys.stdout.buffer.write(read('commercial-journal.json',16777216))
 elif sys.argv[1]=='publish':
  before,registry,target=sys.argv[2:]
  data=sys.stdin.buffer.read(16777217)
  assert len(data)<=16777216 and digest(data)==target
  assert digest(read('registry.json',262144))==registry and digest(read('commercial-journal.json',16777216))==before
  tmp='.commercial-publish-'+uuid.uuid4().hex
  f=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=d)
  try:
   with os.fdopen(os.dup(f),'wb') as out:out.write(data);out.flush();os.fsync(out.fileno())
  finally:os.close(f)
  assert digest(read('registry.json',262144))==registry and digest(read('commercial-journal.json',16777216))==before
  os.replace(tmp,'commercial-journal.json',src_dir_fd=d,dst_dir_fd=d)
  os.fsync(d)
  assert digest(read('commercial-journal.json',16777216))==target
 else:raise ValueError('invalid operation')
finally:os.close(d)`;
function call(args:string[],input?:Buffer){
 const r=spawnSync('/usr/sbin/runuser',['-u','iassetspro-vendor','--','/usr/bin/python3','-I','-c',worker,...args],{input,env:commandEnv,timeout:30000,maxBuffer:limit+262144});
 if(r.error||r.status!==0)throw new Error('Console projection operation refused or uncertain');return r.stdout;
}
function write(path:string,bytes:Buffer|string){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}}
function sync(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
async function main(){
 const [mode,reference,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!reference||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private owner invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);privateDirectory(history);
  const registry=privateRead(join(root,'registry.json'),262144),owner=privateRead(join(root,'commercial-journal.json'),limit),published=call(['read-journal']);
  const customers=new Set(parseVendorRegistry(JSON.parse(registry.toString())).map(c=>c.id));
  const review=reviewCommercialPublication(owner,published,registry,call(['read-registry']),customers,reference);
  if(mode==='--preview'){console.log(JSON.stringify(review));return;}
  if(digest!==review.reviewDigest||review.status==='already_current')throw new Error('Exact changed publication review required');
  const dir=join(history,'publication-'+review.reviewDigest);mkdirSync(dir,{mode:0o700});
  write(join(dir,'before.json'),published);write(join(dir,'after.json'),owner);write(join(dir,'review.json'),JSON.stringify(review,null,2)+'\n');sync(dir);sync(history);
  if(!privateRead(join(root,'registry.json'),262144).equals(registry)||!privateRead(join(root,'commercial-journal.json'),limit).equals(owner))throw new Error('Canonical journal changed');
  call(['publish',review.previousSha256,review.registrySha256,review.ownerSha256],owner);
  if(!call(['read-journal']).equals(owner))throw new Error('Projection readback differs');
  write(join(dir,'published.json'),JSON.stringify({reviewDigest:review.reviewDigest,status:'published',at:new Date().toISOString()})+'\n');sync(dir);
  console.log(JSON.stringify({...review,status:'commercial_projection_published'}));
 });
}
main().catch(()=>{console.error('Commercial projection refused or uncertain; inspect retained evidence, do not retry blindly.');process.exitCode=1;});
