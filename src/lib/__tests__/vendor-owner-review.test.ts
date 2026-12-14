// @vitest-environment node
import {createHash} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {buildOwnerReviewArtifact,readOwnerReviewArtifact} from '../vendor-owner-review';
import {buildVendorPlan,parseVendorManifest} from '../vendor-entitlement-plan';
import {parseRequestReceipt} from '../vendor-request-ledger';
import type {VendorCustomer} from '../vendor-customer-registry';
const now=new Date('2026-12-14T12:00:00.000Z');
const customer:VendorCustomer={id:'fixture',companyId:'company',database:'fixture_db',hostname:'fixture.example.test',environment:'staging',profile:'full'};
const endpoint={customerId:'fixture',host:'db.example.test',port:5432,database:'fixture_db'};
const manifest={database:'fixture_db',companyId:'company',actorId:'actor',reference:'contract',changes:[{code:'assets',action:'grant',validFrom:'2026-12-14T00:00:00.000Z',validUntil:'2027-01-14T00:00:00.000Z'}]};
const draft={draftOnly:true,customerId:'fixture',environment:'staging',requestedBy:'owner',manifest};
const receipt=parseRequestReceipt({version:1,id:createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),createdAt:'2026-12-14T11:00:00.000Z',status:'unsigned',draft});
const preview=JSON.parse(JSON.stringify({mode:'--preview',company:{id:'company',companyName:'Fixture'},...buildVendorPlan(parseVendorManifest(manifest),[{id:'asset',code:'assets',isSystemLicensed:false,validFrom:null,validUntil:null,updatedAt:now,companyModules:[]}],now)}));
describe('exact owner transaction review, not authorization',()=>{
 it('projects only requested before/after license and activation state without internal ids',()=>{
  const artifact=buildOwnerReviewArtifact(receipt,preview,customer,endpoint,now);
  const reviewed=readOwnerReviewArtifact(artifact,receipt,customer,endpoint,now);
  expect(reviewed.modules).toEqual([{code:'assets',currentLicensed:false,currentActivated:false,currentFrom:null,currentUntil:null,nextLicensed:true,nextFrom:manifest.changes[0].validFrom,nextUntil:manifest.changes[0].validUntil,companyLicense:'grant',nextActivated:false}]);
  expect(reviewed.planDigest).toBe(preview.digest);expect(reviewed).not.toHaveProperty('preview');expect(reviewed).not.toHaveProperty('signature');expect(reviewed).not.toHaveProperty('authorization');
 });
 it('refuses expired, future, foreign and altered review evidence',()=>{
  const a=buildOwnerReviewArtifact(receipt,preview,customer,endpoint,now);
  expect(()=>readOwnerReviewArtifact(a,receipt,customer,endpoint,new Date(a.expiresAt))).toThrow();
  expect(()=>readOwnerReviewArtifact(a,receipt,customer,endpoint,new Date(now.getTime()-1))).toThrow();
  expect(()=>readOwnerReviewArtifact({...a,expiresAt:'2026-12-15T12:00:00.000Z'},receipt,customer,endpoint,now)).toThrow();
  expect(()=>readOwnerReviewArtifact({...a,planDigest:'0'.repeat(64)},receipt,customer,endpoint,now)).toThrow();
  expect(()=>readOwnerReviewArtifact(a,receipt,{...customer,companyId:'other'},endpoint,now)).toThrow();
  expect(()=>readOwnerReviewArtifact(a,receipt,customer,{...endpoint,host:'other.example.test'},now)).toThrow();
  expect(()=>readOwnerReviewArtifact(a,receipt,customer,{...endpoint,port:6432},now)).toThrow();
  expect(()=>readOwnerReviewArtifact({...a,preview:{...preview,entries:[{...preview.entries[0],companyLicense:'preserve'}]}},receipt,customer,endpoint,now)).toThrow();
 });
});
