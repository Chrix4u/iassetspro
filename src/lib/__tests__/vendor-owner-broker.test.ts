// @vitest-environment node
import {createHash,generateKeyPairSync} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe,it,expect,vi} from 'vitest';
import {buildVendorPlan,parseVendorManifest} from '../vendor-entitlement-plan';
import {parseRequestReceipt} from '../vendor-request-ledger';
import {buildOwnerReviewArtifact} from '../vendor-owner-review';
import {parseOwnerAuthorizationPolicy,verifyOwnerLicenseAuthorization} from '../vendor-owner-authorization';
import {createOwnerChallengeStore} from '../vendor-owner-challenges';
import {brokerCredentialRevision,createOwnerAuthorizationBroker} from '../vendor-owner-broker';
import {verifyOwnerPassword} from '../vendor-owner-password-store';
import type {VendorConsoleOperator} from '../vendor-console-operators';
import type {VendorCustomer} from '../vendor-customer-registry';
vi.mock('../vendor-owner-password-store',()=>({verifyOwnerPassword:vi.fn(()=>true)}));
const start=new Date('2026-12-14T12:00:00.000Z');
const customer:VendorCustomer={id:'fixture',companyId:'company',database:'fixture_db',hostname:'fixture.example.test',environment:'staging',profile:'full'};
const target={customerId:customer.id,host:'127.0.0.1',port:5432,database:customer.database,user:'inspection-fixture'};
const manifest={database:customer.database,companyId:customer.companyId,actorId:'actor',reference:'contract',changes:[{code:'assets',action:'revoke'}]};
const draft={draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'fixture-owner',manifest};
const receipt=parseRequestReceipt({version:1,id:createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),createdAt:'2026-12-14T11:00:00.000Z',status:'unsigned',draft});
const preview=JSON.parse(JSON.stringify({mode:'--preview',company:{id:customer.companyId,companyName:'Fixture'},...buildVendorPlan(parseVendorManifest(manifest),[{id:'asset',code:'assets',isSystemLicensed:true,validFrom:null,validUntil:null,updatedAt:start,companyModules:[]}],start)}));
const review=buildOwnerReviewArtifact(receipt,preview,customer,target,start);
function fixture(run:(f:ReturnType<typeof setup>)=>void){const root=mkdtempSync(join(tmpdir(),'iap-broker-fixture-'));try{run(setup(root));}finally{rmSync(root,{recursive:true,force:true});}}
function setup(root:string){
 vi.mocked(verifyOwnerPassword).mockReset().mockReturnValue(true);
 const key=generateKeyPairSync('ed25519');
 const operator:VendorConsoleOperator={id:'fixture-owner',tokenHash:'a'.repeat(64),customers:['fixture'],requesterActors:{fixture:'actor'},passwordManagement:true,passwordVerifier:{salt:'fixture-only-mocked',verifier:'fixture-only-mocked'},mfaGeneration:'b'.repeat(32)};
 const credentialRevision=brokerCredentialRevision(operator);
 const policy=parseOwnerAuthorizationPolicy({version:1,brokerId:'fixture-broker',publicKey:key.publicKey.export({format:'der',type:'spki'}).toString('base64'),revision:'c'.repeat(64),ownerId:operator.id,credentialRevision,customers:{fixture:'actor'}});
 const session={ownerId:operator.id,binding:'d'.repeat(64),credentialRevision,authentication:'login' as 'login'|'recover'|'enroll',expiresAt:'2026-12-14T12:10:00.000Z'};
 const context={policy,operator,session,receipt,review,customer,target};
 let time=start.getTime();
 const mfa={status:vi.fn(()=>({status:'active' as const,recoveryRemaining:10})),verify:vi.fn(()=>true)};
 const deps={current:()=>context,challenges:createOwnerChallengeStore(root,process.getuid!()),mfa,signingKey:key.privateKey,now:()=>new Date(time)};
 const broker=createOwnerAuthorizationBroker(deps);
 const confirm=(challenge:ReturnType<typeof broker.begin>)=>({challengeId:challenge.challengeId,expiresAt:challenge.expiresAt,reviewFingerprint:challenge.review.reviewFingerprint,password:'mocked-factor-input',factor:'mocked-factor-input',confirmed:true});
 return {context,broker,deps,mfa,confirm,advance:(ms:number)=>{time+=ms;}};
}
describe('independent broker core and durable single-use confirmation',()=>{
 it('issues exact reviewed challenge, verifies fresh factors and produces worker-verifiable evidence once',()=>fixture(f=>{
  const challenge=f.broker.begin(),input=f.confirm(challenge);
  const envelope=f.broker.confirm(input);
  expect(verifyOwnerLicenseAuthorization(envelope,f.context.policy,receipt,review,customer,target,start)).toMatchObject({requestId:receipt.id,authorizationType:'owner_mfa'});
  expect(f.mfa.verify).toHaveBeenCalledOnce();
  const restarted=createOwnerAuthorizationBroker(f.deps);
  expect(()=>restarted.confirm(input)).toThrow();
  expect(f.mfa.verify).toHaveBeenCalledOnce();
 }));
 it('consumes failed confirmation before checking factors and limits issuance',()=>fixture(f=>{
  const challenge=f.broker.begin(),input=f.confirm(challenge);
  expect(()=>f.broker.begin()).toThrow();
  vi.mocked(verifyOwnerPassword).mockReturnValue(false);
  expect(()=>f.broker.confirm(input)).toThrow(/verification failed/);
  vi.mocked(verifyOwnerPassword).mockReturnValue(true);
  expect(()=>f.broker.confirm(input)).toThrow();
  expect(f.mfa.verify).not.toHaveBeenCalled();
 }));
 it('rejects changed scope, recovered sessions, stale review and changed credential revision',()=>fixture(f=>{
  const challenge=f.broker.begin(),input=f.confirm(challenge);
  f.context.session.authentication='recover';expect(()=>f.broker.confirm(input)).toThrow();f.context.session.authentication='login';
  f.context.session.binding='e'.repeat(64);expect(()=>f.broker.confirm(input)).toThrow();f.context.session.binding='d'.repeat(64);
  f.context.policy.credentialRevision='0'.repeat(64);expect(()=>f.broker.confirm(input)).toThrow();
  f.context.policy.credentialRevision=f.context.session.credentialRevision;
  f.advance(120000);expect(()=>f.broker.confirm(input)).toThrow();
  expect(f.mfa.verify).not.toHaveBeenCalled();
 }));
 it('rejects authority changes during factor verification',()=>fixture(f=>{
  const input=f.confirm(f.broker.begin());
  f.mfa.verify.mockImplementation(()=>{f.context.policy.revision='0'.repeat(64);return true;});
  expect(()=>f.broker.confirm(input)).toThrow(/changed/);
 }));
});
