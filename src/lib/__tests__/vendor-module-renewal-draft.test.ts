import {describe,expect,it} from 'vitest';
import { createCustomerRenewalDraft, validateCustomerRenewalManifest, renewalReference } from '../vendor-module-renewal-draft';
import type { VendorCustomer } from '../vendor-customer-registry';
const c:VendorCustomer={id:'customer',companyId:'company',database:'customer_db',hostname:'customer.example.test',environment:'staging',profile:'full'};
const operator={id:'owner',customers:['customer'],requesterActors:{customer:'actor'},tokenHash:'a'.repeat(64)};
const r={id:'d2f99f10-c390-489d-a089-cb3195e5f211',months:1,items:[
 {moduleId:'a',code:'repairs',validFrom:'2026-01-01T00:00:00.000Z',validUntil:'2027-01-31T12:00:00.000Z'},
 {moduleId:'b',code:'assets',validFrom:'2026-01-01T00:00:00.000Z',validUntil:'2026-12-01T00:00:00.000Z'}],status:'pending' as const,createdAt:'2027-01-01T00:00:00.000Z'};
const now=new Date('2027-01-01T10:15:00.000Z');
const snapshot={customer:c,companyName:'Fixture',observedAt:now.toISOString(),modules:r.items.map(m=>({code:m.code,core:false,allowed:true,vendorAuthorized:true,licensed:true,operational:true,requiresReview:false,validFrom:new Date(m.validFrom),validUntil:new Date(m.validUntil)}))};
const moduleRows=r.items.map(m=>({id:m.moduleId,code:m.code,isSystemLicensed:true,validFrom:new Date(m.validFrom),validUntil:new Date(m.validUntil),updatedAt:now,companyModules:[{id:'cm-'+m.moduleId,companyId:'__default__',isActive:true,isEnabled:true,licensedAt:new Date(m.validFrom),updatedAt:now}]}));
describe('customer-originated protected renewal draft',()=>{
 it('preserves unexpired time and renews expired from exact review anchor, clamping end-of-month',()=>{
  const draft=createCustomerRenewalDraft(c,operator,snapshot,r,now);
  expect(draft.manifest.reference).toBe(renewalReference(r.id,now));
  expect(draft.manifest.changes).toEqual([
   {code:'assets',action:'grant',validFrom:r.items[1].validFrom,validUntil:'2027-02-01T10:15:00.000Z'},
   {code:'repairs',action:'grant',validFrom:r.items[0].validFrom,validUntil:'2027-02-28T12:00:00.000Z'},
  ]);
  expect(()=>validateCustomerRenewalManifest(draft.manifest,r,moduleRows,now)).not.toThrow();
 });
 it('rejects stale, completed, revoked, wrong selection, modified expiry or mismatched scope',()=>{
  const draft=createCustomerRenewalDraft(c,operator,snapshot,r,now);
  expect(()=>createCustomerRenewalDraft(c,operator,snapshot,{...r,status:'completed'},now)).toThrow();
  expect(()=>createCustomerRenewalDraft({...c,profile:'repairs-pilot'},operator,snapshot,r,now)).toThrow();
  expect(()=>validateCustomerRenewalManifest(draft.manifest,r,[{...moduleRows[0],isSystemLicensed:false},moduleRows[1]],now)).toThrow();
  expect(()=>validateCustomerRenewalManifest({...draft.manifest,changes:draft.manifest.changes.slice(0,1)},r,moduleRows,now)).toThrow();
  expect(()=>validateCustomerRenewalManifest({...draft.manifest,changes:draft.manifest.changes.map(x=>({...x,validUntil:'2099-01-01T00:00:00.000Z'}))},r,moduleRows,now)).toThrow();
  expect(()=>validateCustomerRenewalManifest(draft.manifest,r,moduleRows,new Date('2027-01-03Z'))).toThrow();
 });
});
