/** Disposable CI service acceptance. Never invoke against a customer installation. */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import type { PrismaClient } from '@prisma/client';
import type { VendorCustomer } from '../src/lib/vendor-customer-registry';
import type { RequestReceipt } from '../src/lib/vendor-request-ledger';

export async function verifyVendorConsoleServiceFixture(db:PrismaClient,customer:VendorCustomer,receipt:RequestReceipt,ownerUrl:string,pendingRenewalId:string){
 const target=new URL(ownerUrl);
 if(process.env.CI!=='true'||process.env.REPAIRS_STANDALONE_FIXTURE!=='1'||process.getuid?.()===0||target.hostname!=='127.0.0.1'||target.pathname!=='/repairs_standalone_uat'||customer.database!=='repairs_standalone_uat'||customer.environment!=='staging')throw new Error('Disposable non-root CI service fixture required');
 const names=await db.$queryRaw<{name:string}[]>`SELECT current_database() AS name`;
 assert.equal(names[0]?.name,customer.database);
 const role='iassetspro_ci_console_reader',password=randomBytes(32).toString('hex');
 // This role exists only in the hosted CI PostgreSQL service container.
 await db.$executeRawUnsafe(`CREATE ROLE iassetspro_ci_console_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`);
 await db.$executeRaw`GRANT USAGE ON SCHEMA public TO iassetspro_ci_console_reader`;
 await db.$executeRaw`GRANT SELECT ON public.vendor_inspection_company,public.vendor_inspection_modules,public.vendor_inspection_completions,public.vendor_inspection_module_renewals TO iassetspro_ci_console_reader`;
 const directory=mkdtempSync(join(tmpdir(),'iassetspro-ci-console-'));
 const token=randomBytes(32).toString('hex');
 const dsn=new URL(ownerUrl);dsn.username=role;dsn.password=password;
 const write=(name:string,data:unknown)=>writeFileSync(join(directory,name),JSON.stringify(data),{mode:0o600});
 mkdirSync(join(directory,'requests'),{mode:0o700});
 write('registry.json',{version:1,customers:[customer]});
 write('inspection-endpoints.json',{version:1,endpoints:[{customerId:customer.id,host:target.hostname,port:Number(target.port||5432),database:customer.database,user:role}]});
 write('operators.json',{version:1,operators:[{id:receipt.draft.requestedBy,tokenHash:createHash('sha256').update(token).digest('hex'),customers:[customer.id],requesterActors:{[customer.id]:receipt.draft.manifest.actorId}}]});
 writeFileSync(join(directory,customer.id+'.dsn'),dsn.toString(),{mode:0o600});
 write('requests/'+receipt.id+'.json',receipt);
 const probe=createServer();await new Promise<void>((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
 const address=probe.address();if(!address||typeof address==='string')throw new Error('Fixture port unavailable');const port=String(address.port);await new Promise<void>(resolve=>probe.close(()=>resolve()));
 const runtime=join(directory,'runtime');
 const revision=spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'});assert.equal(revision.status,0);
 const packed=spawnSync('bash',['scripts/package-vendor-console.sh',runtime,revision.stdout.trim()],{encoding:'utf8',timeout:60000});assert.equal(packed.status,0,'Standalone console packaging failed');
 const args=['--no-env-file','scripts/vendor-console.js',directory,port];
 // Do not inherit the owner DSN or other application secrets into the console process.
 const env:NodeJS.ProcessEnv={PATH:process.env.PATH,HOME:process.env.HOME,CI:'true',NODE_ENV:'production'};
 let child:ReturnType<typeof spawn>|undefined;
 try{
  const check=spawnSync('bun',[...args,'--check'],{cwd:runtime,env,encoding:'utf8',timeout:45000});
  assert.equal(check.status,0,'Dedicated console preflight failed');assert.match(check.stdout,/configuration-verified/);
  const running=spawn('bun',args,{cwd:runtime,env,stdio:['ignore','pipe','pipe']});child=running;
  const base='http://127.0.0.1:'+port;
  let ready=false;for(let i=0;i<100;i++){if(running.exitCode!==null)break;try{const response=await fetch(base,{signal:AbortSignal.timeout(500)});if(response.status===401){ready=true;break;}}catch{/* wait for listener */}await new Promise(r=>setTimeout(r,100));}
  assert.ok(ready,'Private console did not start');
  const headers={authorization:'Basic '+Buffer.from(receipt.draft.requestedBy+':'+token).toString('base64')};
  const get=(path:string)=>fetch(base+path,{headers,signal:AbortSignal.timeout(20000)});
  const inventory=await get('/');assert.equal(inventory.status,200);assert.match(await inventory.text(),/Customer installations/);
  const count=await get('/notifications/renewals');assert.equal(count.status,200);assert.deepEqual(await count.json(),{pending:1,complete:true,observed:1,total:1});
  const inbox=await get('/renewals');assert.equal(inbox.status,200);const inboxHtml=await inbox.text();assert.ok(inboxHtml.includes(pendingRenewalId));assert.ok(inboxHtml.includes('Prepare owner review'));assert.match(inboxHtml,/class="navlink active" href="\/renewals" aria-current="page"/);
  assert.equal((await fetch(base+'/notifications/renewals')).status,401);
  console.log('Actual packaged console returned scoped pending notification count and actionable renewal inbox.');
  const detail=await get('/customer/'+customer.id);assert.equal(detail.status,200);assert.match(await detail.text(),/repairs/);
  const requests=await get('/customer/'+customer.id+'/requests');assert.equal(requests.status,200);assert.match(await requests.text(),/Execution recorded/);
  const download=await get('/customer/'+customer.id+'/requests/'+receipt.id);assert.equal(download.status,200);assert.deepEqual(await download.json(),receipt);
  const draftPath='/customer/'+customer.id+'/license-draft';
  assert.equal((await get(draftPath)).status,200);
  const form=new URLSearchParams({module:'assets',action:'revoke',reference:'ci-console-draft'});
  const submitted=await fetch(base+draftPath,{method:'POST',headers:{...headers,origin:base,'content-type':'application/x-www-form-urlencoded'},body:form.toString(),signal:AbortSignal.timeout(20000)});
  assert.equal(submitted.status,200);const newReceipt=await submitted.json();assert.equal(newReceipt.status,'unsigned');assert.notEqual(newReceipt.id,receipt.id);
  const register=await get('/customer/'+customer.id+'/requests');assert.equal(register.status,200);const html=await register.text();assert.match(html,/Execution recorded/);assert.match(html,/Execution not confirmed/);
  assert.equal((await get('/customer/foreign')).status,404);
  assert.equal((await fetch(base+'/customer/'+customer.id,{method:'POST',headers,signal:AbortSignal.timeout(5000)})).status,405);
  console.log('Actual private console service accepted dedicated login, authenticated inventory, recorded completion, receipt download and foreign-target denial.');
 }finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise<void>(resolve=>{if(child!.exitCode!==null)return resolve();const timer=setTimeout(()=>{child!.kill('SIGKILL');resolve();},5000);child!.once('exit',()=>{clearTimeout(timer);resolve();});});}
  rmSync(directory,{recursive:true,force:true});
 }
}
