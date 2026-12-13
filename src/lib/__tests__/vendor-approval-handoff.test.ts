// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,readdirSync,readFileSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApprovalHandoffStore,parseApprovalHandoff} from '../vendor-approval-handoff';
import {createRequestLedger} from '../vendor-request-ledger';
import {approvalSigningBytes,parseApprovalAuthorities,verifyVendorLicenseApproval} from '../vendor-license-approval';
import type {VendorCustomer} from '../vendor-customer-registry';
const customer:VendorCustomer={id:'fixture',companyId:'company',database:'fixture_db',hostname:'fixture.example.test',environment:'staging',profile:'full'};
const target={host:'127.0.0.1',port:5432,database:customer.database};
describe('signed approval handoff store',()=>{
 it('stores only verified receipt-bound independent signatures, preserves exact evidence and is idempotent',()=>{
  const root=mkdtempSync(join(tmpdir(),'approval-inbox-test-'));
  try{
   const inbox=join(root,'inbox'),requests=join(root,'requests');mkdirSync(inbox,{mode:0o700});mkdirSync(requests,{mode:0o700});
   const ledger=createRequestLedger(requests,process.getuid!()),store=createApprovalHandoffStore(inbox,process.getuid!());
   const receipt=ledger.submit({draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'requester',manifest:{database:customer.database,companyId:customer.companyId,actorId:'actor',reference:'fixture-contract',changes:[{code:'repairs',action:'revoke'}]}});
   const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519');
   const authorities=parseApprovalAuthorities({version:1,authorities:[{id:'requester',role:'requester',publicKey:a.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{fixture:'actor'}},{id:'reviewer',role:'approver',publicKey:b.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{fixture:'reviewer-actor'}}]});
   const now=new Date(Date.parse(receipt.createdAt)+1000),payload={version:2,customerId:customer.id,environment:customer.environment,hostname:customer.hostname,databaseHost:target.host,databasePort:target.port,manifest:receipt.draft.manifest,requestId:receipt.id,planDigest:'a'.repeat(64),issuedAt:receipt.createdAt,expiresAt:new Date(now.getTime()+60000).toISOString()};
   const bytes=approvalSigningBytes(payload),envelope={payload,signatures:[{operatorId:'requester',signature:sign(null,bytes,a.privateKey).toString('base64')},{operatorId:'reviewer',signature:sign(null,bytes,b.privateKey).toString('base64')}]};
   const submit=(e:unknown=envelope,at=now)=>store.submit(receipt,e,authorities,customer,target,'reviewer',at);
   expect(()=>submit({...envelope,signatures:[envelope.signatures[0]]})).toThrow();
   expect(()=>submit({...envelope,payload:{...payload,planDigest:'b'.repeat(64)}})).toThrow();
   expect(()=>submit(envelope,new Date(payload.expiresAt))).toThrow();
   expect(readdirSync(inbox)).toEqual([]);
   const saved=submit();expect(saved.receipt).toEqual(receipt);expect(saved.envelope).toEqual(envelope);
   expect(submit()).toEqual(saved);expect(store.list(receipt)).toEqual([saved]);
   const file=join(inbox,receipt.id+'-'+saved.fingerprint+'.json');
   const reread=parseApprovalHandoff(JSON.parse(readFileSync(file,'utf8')));
   expect(verifyVendorLicenseApproval(reread.envelope,authorities,customer,target,now,reread.receipt).approvalFingerprint).toBe(saved.fingerprint);
   expect(()=>store.submit(receipt,envelope,authorities,{...customer,hostname:'other.example.test'},target,'reviewer',now)).toThrow();
   chmodSync(file,0o644);expect(()=>store.list(receipt)).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
 });
});
