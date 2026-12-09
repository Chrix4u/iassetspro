/** Disposable local Redis fixture; never accepts a runtime endpoint or existing customer configuration. */
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import Redis from 'ioredis';
import {Queue,Worker} from 'bullmq';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {buildCustomerConfigPackage} from '../src/lib/customer-config-package';
async function main(){
 const [mode,...extra]=process.argv.slice(2);
 if(extra.length||!['--local-fixture','--hosted-fixture'].includes(mode)||mode==='--hosted-fixture'&&(process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'))throw new Error('Explicit disposable fixture invocation required');
 const root=mkdtempSync('/tmp/ia-cfg-fixture-'),socket=join(root,'redis.sock'),container='iassetspro-config-fixture-'+process.pid;
 const plan=prepareCustomerInstallation({version:1,customerId:'fixture',hostname:'fixture.example.test',environment:'staging',release:'a'.repeat(40),databasePort:5432,appPort:3101,redisPort:16479,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[5432],reservedPaths:[],serviceNames:[],osAccounts:[]});
 const pkg=buildCustomerConfigPackage(plan),env=JSON.parse(String(pkg.files['runtime-env.json'])),url=new URL(env.REDIS_URL);
 writeFileSync(join(root,'redis.acl'),pkg.files['redis.acl'],{mode:0o600});
 const inner=mode==='--hosted-fixture'?'/fixture':root;
 const args=['--port','0','--unixsocket',join(inner,'redis.sock'),'--unixsocketperm','700','--aclfile',join(inner,'redis.acl'),'--dir',inner,'--databases','1','--save','','--appendonly','no','--maxmemory','256mb','--maxmemory-policy','noeviction'];
 const proc=mode==='--hosted-fixture'?spawn('docker',['run','--rm','--network','none','--name',container,'--user',process.getuid!()+':'+process.getgid!(),'-v',root+':/fixture','redis:7-alpine','redis-server',...args],{stdio:'ignore'}):spawn('redis-server',args,{stdio:'ignore'});
 let ended=false;
 const closed=new Promise<void>(resolve=>{proc.once('close',()=>{ended=true;resolve();});proc.once('error',()=>{ended=true;resolve();});});
 const clients:Redis[]=[];let queue:Queue|undefined,worker:Worker|undefined;
 try{
  for(let i=0;i<150&&!existsSync(socket)&&!ended;i++)await delay(100);
  assert.ok(existsSync(socket)&&!ended,'Disposable Redis socket unavailable');
  const conn=(authenticated:boolean)=>{const r=new Redis({path:socket,lazyConnect:true,enableReadyCheck:false,maxRetriesPerRequest:null,retryStrategy:()=>null,...(authenticated?{username:url.username,password:url.password}:{})});r.on('error',()=>{});clients.push(r);return r;};
  const anon=conn(false);await anon.connect();await assert.rejects(anon.ping(),/NOAUTH/);
  const client=conn(true);await client.connect();assert.equal(await client.ping(),'PONG');
  await assert.rejects(client.config('GET','maxmemory'),/NOPERM/);
  await assert.rejects(client.acl('LIST'),/NOPERM/);
  await assert.rejects(client.flushall(),/NOPERM/);
  await assert.rejects(client.flushdb(),/NOPERM/);
  queue=new Queue('config-fixture',{connection:conn(true)});
  worker=new Worker('config-fixture',async job=>({marker:job.data.marker}),{connection:conn(true)});
  queue.on('error',()=>{});worker.on('error',()=>{});
  await worker.waitUntilReady();
  const job=await queue.add('roundtrip',{marker:'fixture'});
  let state=await job.getState();
  for(let i=0;i<100&&!['completed','failed'].includes(state);i++){await delay(100);state=await job.getState();}
  assert.equal(state,'completed');
  console.log('Generated ACL: anonymous/admin/destructive operations denied; authenticated BullMQ round trip passed.');
 }finally{
  if(worker)await worker.close(true).catch(()=>{});
  if(queue)await queue.close().catch(()=>{});
  for(const c of clients)c.disconnect();
  if(mode==='--hosted-fixture')spawnSync('docker',['stop','--time','2',container],{stdio:'ignore',timeout:10000});
  else if(!ended)proc.kill('SIGTERM');
  await Promise.race([closed,delay(5000)]);
  if(ended)rmSync(root,{recursive:true,force:true});
 }
}
main().catch(()=>{console.error('Disposable configuration ACL rehearsal failed; no credentials emitted.');process.exitCode=1;});
