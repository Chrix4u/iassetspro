// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,chmodSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApprovalHandoffStore} from '../vendor-approval-handoff';
import {createRequestLedger} from '../vendor-request-ledger';
import {approvalSigningBytes,parseApprovalAuthorities} from '../vendor-license-approval';
import {createExecutionQueue,mayQueueExecution} from '../vendor-execution-queue';
import {createExecutionAttempts} from '../vendor-execution-attempts';
import type {VendorCustomer} from '../vendor-customer-registry';
const customer:VendorCustomer={id:'fixture',companyId:'company',database:'fixture_db',hostname:'fixture.example.test',environment:'staging',profile:'full'};
const target={host:'127.0.0.1',port:5432,database:customer.database};
describe('durable approved execution dispatch',()=>{
 it('requires exact signed authorization, original requester scope and immutable one-shot claims',()=>{
  const root=mkdtempSync(join(tmpdir(),'iap-execution-queue-'));
  try{
   for(const name of ['inbox','requests','queue','attempts'])mkdirSync(join(root,name),{mode:0o700});
   const uid=process.getuid!(),ledger=createRequestLedger(join(root,'requests'),uid),store=createApprovalHandoffStore(join(root,'inbox'),uid),queue=createExecutionQueue(join(root,'queue'),uid),attempts=createExecutionAttempts(join(root,'attempts'),uid);
   const receipt=ledger.submit({draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'requester',manifest:{database:customer.database,companyId:customer.companyId,actorId:'actor',reference:'fixture-contract',changes:[{code:'assets',action:'revoke'}]}});
   const operator={id:'requester',tokenHash:'a'.repeat(64),customers:['fixture'],requesterActors:{fixture:'actor'}};
   const reviewer={id:'reviewer',tokenHash:'b'.repeat(64),customers:['fixture'],reviewCustomers:['fixture']};
   const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519');
   const authorities=parseApprovalAuthorities({version:1,authorities:[{id:'requester',role:'requester',publicKey:a.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{fixture:'actor'}},{id:'reviewer',role:'approver',publicKey:b.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{fixture:'reviewer-actor'}}]});
   const now=new Date(Date.parse(receipt.createdAt)+1000),payload={version:2,customerId:customer.id,environment:customer.environment,hostname:customer.hostname,databaseHost:target.host,databasePort:target.port,manifest:receipt.draft.manifest,requestId:receipt.id,planDigest:'a'.repeat(64),issuedAt:receipt.createdAt,expiresAt:new Date(now.getTime()+60000).toISOString()};
   const bytes=approvalSigningBytes(payload),envelope={payload,signatures:[{operatorId:'requester',signature:sign(null,bytes,a.privateKey).toString('base64')},{operatorId:'reviewer',signature:sign(null,bytes,b.privateKey).toString('base64')}]};
   const handoff=store.submit(receipt,envelope,authorities,customer,target,'reviewer',now);
   expect(mayQueueExecution(reviewer,customer,receipt)).toBe(false);
   expect(()=>queue.submit(receipt,handoff,authorities,customer,target,reviewer,now)).toThrow();
   expect(()=>queue.submit(receipt,{...handoff,envelope:{...envelope,signatures:[envelope.signatures[0]]}},authorities,customer,target,operator,now)).toThrow();
   expect(()=>queue.submit(receipt,handoff,authorities,customer,target,operator,new Date(payload.expiresAt))).toThrow();
   expect(queue.jobs()).toEqual([]);
   const job=queue.submit(receipt,handoff,authorities,customer,target,operator,now);
   expect(queue.submit(receipt,handoff,authorities,customer,target,operator,now)).toEqual(job);
   expect(queue.list(receipt)).toEqual([job]);expect(queue.get(receipt.id,handoff.fingerprint)).toEqual(job);
   expect(attempts.has(receipt.id)).toBe(false);attempts.claim(job,now);expect(attempts.has(receipt.id)).toBe(true);
   expect(()=>attempts.claim({...job,fingerprint:'b'.repeat(64)},now)).toThrow();
   expect(()=>attempts.has('../other')).toThrow();
   const file=join(root,'queue',receipt.id+'-'+handoff.fingerprint+'.json');
   chmodSync(file,0o644);expect(()=>queue.jobs()).toThrow();chmodSync(file,0o600);
   writeFileSync(file,JSON.stringify({...job,fingerprint:'f'.repeat(64)}));expect(()=>queue.jobs()).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
 });
});
