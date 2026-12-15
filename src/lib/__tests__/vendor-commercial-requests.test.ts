// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {mkdtempSync,rmSync,chmodSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCommercialRequestRegister,reviewCommercialRequest} from '../vendor-commercial-requests';
import {commercialRequestsPage,commercialRequestPage} from '../vendor-commercial-request-views';
import {prepareBillingDraft} from '../vendor-commercial-draft';
import type {VendorConsoleOperator} from '../vendor-console-operators';
const now=new Date('2026-12-14T12:00:00.000Z'),customers=new Set(['fixture','other']);
const operator:VendorConsoleOperator={id:'fixture-owner',tokenHash:'a'.repeat(64),customers:'all',commercialCustomers:['fixture'],commercialRequestCustomers:['fixture'],commercialCatalog:true};
const journal:unknown[]=[];
const draft=prepareBillingDraft(journal,customers,operator,'price',null,new URLSearchParams('eventId=e1&requestReference=ref1&packageId=p1&priceId=v1&currency=GHS&amount=150.25&modules=repairs'),now);
describe('saved unsigned commercial requests',()=>{
 it('retains exact proposals without mutating journal, scopes reads, and detects changes',()=>{
  const root=mkdtempSync(join(tmpdir(),'iap-commercial-register-'));
  try{
   const reg=createCommercialRequestRegister(root,process.getuid!());
   const receipt=reg.submit(draft,journal,customers,operator,now);
   expect(receipt.status).toBe('unsigned');expect(journal).toEqual([]);
   expect(reg.submit(draft,journal,customers,operator,now)).toEqual(receipt);
   expect(reg.list(operator,customers)).toEqual([receipt]);
   expect(reg.get(receipt.id,{...operator,id:'foreign'},customers)).toBeNull();
   expect(reg.get(receipt.id,{...operator,commercialCatalog:undefined},customers)).toBeNull();
   expect(reviewCommercialRequest(receipt,journal,customers,now).status).toBe('unchanged');
   const other={...draft.event,id:'e2',priceId:'v2'};
   expect(reviewCommercialRequest(receipt,[other],customers,now).status).toBe('changed');
   expect(reviewCommercialRequest(receipt,[draft.event],customers,now).status).toBe('unavailable');
   expect(commercialRequestsPage([receipt])).toContain('/commercial/requests/'+receipt.id);
   expect(commercialRequestPage(receipt,reviewCommercialRequest(receipt,journal,customers,now))).toContain('Independent canonical review');
   const path=join(root,receipt.id+'.json');chmodSync(path,0o644);expect(()=>reg.get(receipt.id,operator,customers)).toThrow();chmodSync(path,0o600);
   const raw=JSON.parse(readFileSync(path,'utf8'));raw.draft.event.amount=1;writeFileSync(path,JSON.stringify(raw));
   expect(()=>reg.get(receipt.id,operator,customers)).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
 });
 it('refuses out-of-scope proposals and hides customer requests after scope revocation',()=>{
  const root=mkdtempSync(join(tmpdir(),'iap-commercial-scope-'));
  try{
   const reg=createCommercialRequestRegister(root,process.getuid!());
   expect(()=>reg.submit(draft,journal,customers,{...operator,commercialCatalog:undefined},now)).toThrow();
   const baseline=[draft.event];
   const sub=prepareBillingDraft(baseline,customers,operator,'subscription','fixture',new URLSearchParams('eventId=s1&requestReference=ref2&subscriptionId=sub1&priceId=v1&startsAt=2026-12-15&endsAt=2027-12-15'),now);
   const r=reg.submit(sub,baseline,customers,operator,now);
   expect(reg.get(r.id,{...operator,commercialRequestCustomers:[]},customers)).toBeNull();
   expect(reg.get(r.id,operator,new Set(['other']))).toBeNull();
  }finally{rmSync(root,{recursive:true,force:true});}
 });
});
