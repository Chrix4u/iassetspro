/** Initialize only an explicitly allocated empty local customer database. */
import {closeSync,constants,fstatSync,openSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {bootstrapCustomerDatabase,parseBootstrapTarget} from '../src/lib/customer-database-bootstrap';
async function main(){
 const [manifest,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!manifest||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Root operator reviewed bootstrap required');
 const fd=openSync(manifest,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);let target;
 try{const stat=fstatSync(fd);if(!stat.isFile()||stat.uid!==0||(stat.mode&0o077)!==0||stat.size>8192)throw new Error('Private root manifest required');target=parseBootstrapTarget(JSON.parse(readFileSync(fd,'utf8')));}finally{closeSync(fd);}
 const revision=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});if(revision.status!==0||revision.stdout.trim()!==target.release)throw new Error('Reviewed release mismatch');
 const dirty=spawnSync('git',['status','--porcelain','--untracked-files=all'],{encoding:'utf8'});if(dirty.status!==0||dirty.stdout.trim())throw new Error('Clean operator checkout required');
 const url=process.env.DATABASE_URL;if(!url)throw new Error('Explicit connection required');
 console.log(JSON.stringify(await bootstrapCustomerDatabase(target,url,mode,digest),null,2));
}
main().catch(()=>{console.error('Customer bootstrap refused or failed. Check the private target and database state; never retry blindly.');process.exitCode=1;});
