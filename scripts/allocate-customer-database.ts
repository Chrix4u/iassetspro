/** Explicit private operator invocation. Not a deployment job; never run against a synthetic live customer. */
import {Client} from 'pg';
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {allocateCustomerDatabase} from '../src/lib/customer-database-allocation';
async function main(){
 const [root,mode,approved,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||extra.length||!(mode==='--preview'&&!approved||mode==='--apply'&&/^[a-f0-9]{64}$/.test(approved??'')))throw new Error('Private operator invocation required');
 const s=lstatSync(root);if(!s.isDirectory()||s.uid!==0||(s.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private directory required');
 const read=(file:string,max:number)=>{const fd=openSync(join(root,file),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const f=fstatSync(fd);if(!f.isFile()||f.uid!==0||(f.mode&0o077)!==0||f.size>max)throw new Error('Private regular file required');return JSON.parse(readFileSync(fd,'utf8')) as unknown;}finally{closeSync(fd);}};
 const plan=prepareCustomerInstallation(read('installation.json',8192),read('allocation-inventory.json',4194304));
 const policy=read('database-allocation.json',8192) as Record<string,unknown>;
 if(!policy||typeof policy!=='object'||Object.keys(policy).length!==4||policy.planDigest!==plan.digest||typeof policy.clusterId!=='string'||typeof policy.adminUrl!=='string'||typeof policy.customerUrl!=='string')throw new Error('Exact reviewed database allocation policy required');
 const u=new URL(policy.adminUrl),target=plan.allocation.bootstrap;
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==target.host||Number(u.port||5432)!==target.port||u.pathname!=='/postgres'||u.search||u.hash||!u.username||!u.password)throw new Error('Explicit local maintenance connection required');
 const client=new Client({host:target.host,port:target.port,database:'postgres',user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),ssl:false,connectionTimeoutMillis:5000,statement_timeout:30000,application_name:'iassetspro-customer-allocation'});
 await client.connect();try{const result=await allocateCustomerDatabase((sql,values)=>client.query(sql,values),plan,policy.clusterId,policy.customerUrl,mode as '--preview'|'--apply',approved);console.log(JSON.stringify(result,null,2));}finally{await client.end();}
}
main().catch(()=>{console.error('Allocation refused or incomplete. Inspect reviewed target and reserved names manually before any retry; no credentials are emitted.');process.exitCode=1;});
