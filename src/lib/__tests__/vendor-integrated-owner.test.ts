// @vitest-environment node
import {createHash,generateKeyPairSync} from 'node:crypto';
import {describe,it,expect,vi} from 'vitest';
import {parseRequestReceipt,type RequestReceipt} from '../vendor-request-ledger';
import {buildVendorPlan,parseVendorManifest} from '../vendor-entitlement-plan';
import {createIntegratedOwnerAuthority,parsePortalOwnerPolicy,verifyPortalOwnerAuthorization} from '../vendor-integrated-owner';
import {verifyOwnerLicenseAuthorization} from '../vendor-owner-authorization';
import {dispatchPortalLicense} from '../vendor-portal-dispatch';
import {createOwnerSessions} from '../vendor-console-session';
import type {VendorCustomer} from '../vendor-customer-registry';
import type {VendorConsoleOperator} from '../vendor-console-operators';
const now=new Date('2026-12-14T12:00:00.000Z');
const customer:VendorCustomer={id:'fixture',companyId:'company',database:'fixture_db',hostname:'fixture.example.test',environment:'staging',profile:'full'};
const target={customerId:customer.id,host:'127.0.0.1',port:5432,database:customer.database,user:'inspection-fixture'};
const manifest={database:customer.database,companyId:customer.companyId,actorId:'actor',reference:'contract',changes:[{code:'assets',action:'revoke'}]};
const draft={draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'fixture-owner',manifest};
const receipt=parseRequestReceipt({version:1,id:createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),createdAt:'2026-12-14T11:00:00.000Z',status:'unsigned',draft});
const preview=JSON.parse(JSON.stringify({mode:'--preview',company:{id:customer.companyId,companyName:'Fixture'},...buildVendorPlan(parseVendorManifest(manifest),[{id:'asset',code:'assets',isSystemLicensed:true,validFrom:null,validUntil:null,updatedAt:now,companyModules:[]}],now)}));
  const operator:VendorConsoleOperator={id:draft.requestedBy,tokenHash:'b'.repeat(64),customers:[customer.id],requesterActors:{fixture:'actor'},passwordManagement:true,passwordVerifier:{salt:'mocked',verifier:'mocked'},mfaGeneration:'c'.repeat(32)};
const key=generateKeyPairSync('ed25519');
const raw={version:2,brokerId:'portal-test',publicKey:key.publicKey.export({format:'der',type:'spki'}).toString('base64'),revision:'d'.repeat(64),ownerId:operator.id,customers:{fixture:'actor'}};
const policy=parsePortalOwnerPolicy(raw,operator);
const ctx={customer,operator,receipt,sessionBinding:'9'.repeat(64)};
function testIssuer(){
 let time=now;
 const delivery=vi.fn<(r:RequestReceipt,review:unknown,envelope:unknown)=>void>();
 const verify=vi.fn(()=>true);
 const authority=createIntegratedOwnerAuthority({policy:()=>policy,key:key.privateKey,mfa:{status:()=>({status:'active' as const,recoveryRemaining:3}),verify},target:()=>target,preview:async()=>preview,deliver:delivery,pending:()=>false,now:()=>time});
 return {authority,verify,delivery,expire:()=>{time=new Date(now.getTime()+300000);},async begin(){
  const x=await authority.begin(ctx);
  return {challengeId:x.challengeId,reviewFingerprint:x.review.reviewFingerprint,confirmed:true,factor:'123456'};
 }};
}
async function signed(){
 const f=testIssuer();f.authority.confirm(ctx,await f.begin());
 const [r,review,envelope]=f.delivery.mock.calls[0];
 return {receipt:r,review,envelope};
}
describe('Super Admin MFA and protected dispatch',()=>{
 it('excludes enrollment, recovery and revoked sessions',()=>{
  const sessions=createOwnerSessions();
  for(const mode of ['recover','enroll'] as const)expect(sessions.binding(sessions.issue(operator,undefined,mode))).toBeNull();
  const cookie=sessions.issue(operator);
  expect(sessions.binding(cookie)).toMatch(/^[a-f0-9]{64}$/);
  sessions.revoke(cookie);expect(sessions.binding(cookie)).toBeNull();
 });
 it('requires a fresh authenticator and a single-use review in the same session',async()=>{
  const f=testIssuer(),input=await f.begin();
  expect(()=>f.authority.confirm({...ctx,sessionBinding:'8'.repeat(64)},input)).toThrow();
  f.verify.mockReturnValueOnce(false);
  expect(()=>f.authority.confirm(ctx,input)).toThrow();
  expect(()=>f.authority.confirm(ctx,input)).toThrow();
  expect(f.verify).toHaveBeenCalledTimes(1);
  const fresh=await f.begin();f.authority.confirm(ctx,fresh);
  expect(()=>f.authority.confirm(ctx,fresh)).toThrow();
  expect(f.delivery).toHaveBeenCalledTimes(1);
 });
 it('rejects a substituted review, changed identity, expired challenge and unconfirmed form',async()=>{
  const f=testIssuer();
  for(const change of [{confirmed:false},{reviewFingerprint:'0'.repeat(64)}]){
   const input=await f.begin();expect(()=>f.authority.confirm(ctx,{...input,...change})).toThrow();
  }
  await expect(f.authority.begin({...ctx,operator:{...operator,tokenHash:'3'.repeat(64)}})).rejects.toThrow();
  await expect(f.authority.begin({...ctx,customer:{...customer,environment:'production'}})).rejects.toThrow();
  const input=await f.begin();f.expire();expect(()=>f.authority.confirm(ctx,input)).toThrow();
  expect(f.delivery).not.toHaveBeenCalled();
 });
 it('does not accept portal evidence on the legacy path or after password rotation',async()=>{
  const j=await signed();
  expect(()=>verifyOwnerLicenseAuthorization(j.envelope,policy,receipt,j.review,customer,target,now)).toThrow();
  const rotated=parsePortalOwnerPolicy(raw,{...operator,tokenHash:'3'.repeat(64)});
  expect(()=>verifyPortalOwnerAuthorization(j.envelope,rotated,receipt,j.review,customer,target,now)).toThrow();
  const tampered=JSON.parse(JSON.stringify(j.envelope));tampered.payload.sessionBinding='f'.repeat(64);
  expect(()=>verifyPortalOwnerAuthorization(tampered,policy,receipt,j.review,customer,target,now)).toThrow();
 });
 it('checks backup, fresh digest and claim, then reconciles a lost reply with the exact audit',async()=>{
  const j=await signed();
  const claim=vi.fn(),checkBackup=vi.fn(async()=>{}),apply=vi.fn(async()=>{throw Error('lost reply');});
  const status=vi.fn(async()=> 'not-confirmed'),recheck=vi.fn(async()=>({digest:preview.digest}));
  const deps={customer,target,policy:()=>policy,receipt:()=>receipt,executor:{apply,status,preview:recheck},claim,claimed:()=>claim.mock.calls.length>0,checkBackup,now:()=>now};
  checkBackup.mockRejectedValueOnce(Error('expired backup'));
  await expect(dispatchPortalLicense(j,deps)).rejects.toThrow('backup');
  recheck.mockResolvedValueOnce({digest:'0'.repeat(64)});
  await expect(dispatchPortalLicense(j,deps)).rejects.toThrow('changed');
  expect(claim).not.toHaveBeenCalled();expect(apply).not.toHaveBeenCalled();
  status.mockResolvedValueOnce('not-confirmed').mockResolvedValueOnce('completed');
  expect(await dispatchPortalLicense(j,deps)).toBe('completed');
  expect(status).toHaveBeenLastCalledWith(receipt,expect.objectContaining({brokerId:raw.brokerId,authorizationType:'owner_mfa',digest:preview.digest}));
  await expect(dispatchPortalLicense(j,deps)).rejects.toThrow();
  expect(claim).toHaveBeenCalledTimes(1);expect(apply).toHaveBeenCalledTimes(1);
 });
});
