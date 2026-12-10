/** Separate root-private owner journal writer; never changes customer licensing or moves money. */
import {createHash,randomUUID} from 'node:crypto';
import {closeSync,constants,fsyncSync,mkdirSync,openSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {privateDirectory,privateRead,withDeploymentLock} from './customer-commissioning-inputs';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {executeCommercialAppend,type CommercialAppendOperations} from '../src/lib/vendor-commercial-append';
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
function syncDir(path:string){const fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}}
function write(path:string,data:Buffer|string){const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}}
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private owner invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);
  const read=(name:string,max:number)=>privateRead(join(root,name),max);
  const registry=parseVendorRegistry(JSON.parse(read('registry.json',262144).toString()));
  const policy=JSON.parse(read('commercial-append-policy.json',8192).toString()) as Record<string,unknown>;
  if(!policy||Object.keys(policy).length!==2||typeof policy.actor!=='string'||typeof policy.approvalReference!=='string')throw new Error('Reviewed owner actor and reference required');
  const event=JSON.parse(read('commercial-event.json',65536).toString());
  const journal=join(root,'commercial-journal.json'),history=join(root,'commercial-history');privateDirectory(history);
  const ops:CommercialAppendOperations={
   readCurrent:()=>read('commercial-journal.json',16*1024*1024),
   retainReview(review,baseline,next){
    const dest=join(history,review.reviewDigest);mkdirSync(dest,{mode:0o700});
    write(join(dest,'before.json'),baseline);write(join(dest,'after.json'),next);
    write(join(dest,'review.json'),JSON.stringify(review,null,2)+'\n');syncDir(dest);syncDir(history);
   },
   replaceCurrent(baselineSha,next){
    const pending=join(root,'.commercial-pending-'+randomUUID());write(pending,next);
    if(sha(read('commercial-journal.json',16*1024*1024))!==baselineSha)throw new Error('Commercial baseline changed');
    renameSync(pending,journal);syncDir(root);
   },
  };
  console.log(JSON.stringify(executeCommercialAppend(event,new Set(registry.map(c=>c.id)),policy.actor,policy.approvalReference,mode as '--preview'|'--apply',ops,digest),null,2));
 });
}
main().catch(()=>{console.error('Commercial append refused or uncertain; inspect private retained evidence; do not retry automatically.');process.exitCode=1;});
