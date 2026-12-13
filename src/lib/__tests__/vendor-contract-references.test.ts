import {describe,it,expect} from 'vitest';
import {contractOptions,generatedRequestReference,parseContractReferences,validateContractReference} from '../vendor-contract-references';
import {createLicenseDraft} from '../vendor-license-draft';
import {draftPage,detailPage,listPage} from '../vendor-console-views';
import type {VendorCustomer} from '../vendor-customer-registry';
import type {VendorConsoleOperator} from '../vendor-console-operators';
import type {RequestReceipt} from '../vendor-request-ledger';
const a:VendorCustomer={id:'alpha',companyId:'a',database:'alpha_db',hostname:'alpha.example.test',environment:'staging',profile:'full'};
const b:VendorCustomer={...a,id:'beta',companyId:'b',database:'beta_db',hostname:'beta.example.test'};
const owner:VendorConsoleOperator={id:'fixture',tokenHash:'a'.repeat(64),customers:['alpha'],requesterActors:{alpha:'actor'}};
const raw={version:1,contracts:[{customerId:'alpha',code:'ALPHA-2027',label:'Existing maintenance contract'},{customerId:'beta',code:'BETA-2027',label:'Foreign contract'}]};
const registered=parseContractReferences(raw,[a,b]);
const m={code:'repairs',core:false,allowed:true,vendorAuthorized:true,licensed:true,operational:true,requiresReview:false,validFrom:new Date('2026-01-01T12:34:56.000Z'),validUntil:new Date('2027-01-01T00:00:00.000Z')};
const snapshot={customer:a,companyName:'Alpha',observedAt:'2026-12-13T00:00:00.000Z',modules:[m]};
const form=(end:string)=>new URLSearchParams({module:'repairs',action:'renew',reference:'ALPHA-2027',validUntil:end});
const now=new Date('2026-12-13T00:00:00.000Z');
const saved=(c:VendorCustomer,ref:string):RequestReceipt=>({version:1,id:'a'.repeat(64),createdAt:now.toISOString(),status:'unsigned',draft:{draftOnly:true,customerId:c.id,environment:c.environment,requestedBy:owner.id,manifest:{database:c.database,companyId:c.companyId,actorId:'actor',reference:ref,changes:[{code:'repairs',action:'revoke'}]}}});
describe('customer-scoped contract references',()=>{
 it('validates explicit catalog, unique case-insensitive codes and known customer ownership',()=>{
  expect(registered).toHaveLength(2);
  const historic=parseContractReferences({version:1,contracts:[{customerId:'alpha',code:'ALPHA-PILOT',label:'Historical recorded licensing reference',source:'recorded entitlement'}]},[a,b]);
  expect(contractOptions(a,historic,[])[0].source).toBe('recorded entitlement');
  expect(()=>parseContractReferences({version:1,contracts:[{customerId:'alpha',code:'TEST',label:'Bad source',source:'unverified'}]},[a,b])).toThrow();

  expect(()=>parseContractReferences({...raw,contracts:[...raw.contracts,{customerId:'beta',code:'alpha-2027',label:'Duplicate'}]},[a,b])).toThrow();
  expect(()=>parseContractReferences({version:1,contracts:[{customerId:'missing',code:'TEST',label:'Unknown'}]},[a,b])).toThrow();
  expect(()=>validateContractReference('BETA-2027',a,registered)).toThrow();
  expect(()=>validateContractReference('alpha-2027',a,registered)).toThrow();
  expect(()=>validateContractReference('ALPHA-2027',a,registered)).not.toThrow();
 });
 it('automatically indexes saved references, distinguishes provenance, and rejects foreign generated codes',()=>{
  const generated=generatedRequestReference(a,now);
  expect(generated).toMatch(/^alpha-REQ-2026-[A-F0-9]{32}$/);
  expect(generatedRequestReference(a,now)).not.toBe(generated);
  expect(()=>validateContractReference(generated,b,registered)).toThrow();
  const refs=contractOptions(a,registered,[saved(a,generated),saved(a,'ALPHA-2027'),saved(b,'FOREIGN'),saved(a,'BETA-2027')]);
  expect(refs.map(x=>x.code)).toEqual(['ALPHA-2027',generated].sort((x,y)=>x.localeCompare(y)));
  expect(refs.find(x=>x.code===generated)?.source).toBe('saved request');
  expect(refs.find(x=>x.code==='ALPHA-2027')?.source).toBe('registered contract');
  const html=draftPage(snapshot,owner,undefined,false,refs);
  expect(html).toContain('reference-search');expect(html).toContain('reference-select');expect(html).toContain('ALPHA-2027');expect(html).not.toContain('BETA-2027');
  expect(html).toContain('not a signed contract');
  expect(listPage([a],owner)).toContain('customer-search');expect(listPage([a],owner)).toContain('/customer/alpha/license-draft');
 });
 it('renews only by extending existing expiry and preserves exact historical start date',()=>{
  const draft=createLicenseDraft(a,owner,snapshot,form('2028-01-01T00:00'),now);
  expect(draft.manifest.changes).toEqual([{code:'repairs',action:'grant',validFrom:m.validFrom.toISOString(),validUntil:'2028-01-01T00:00:00.000Z'}]);
  for(const end of ['2026-12-01T00:00','2027-01-01T00:00','2026-12-31T00:00'])expect(()=>createLicenseDraft(a,owner,snapshot,form(end),now)).toThrow();
  expect(()=>createLicenseDraft(a,owner,{...snapshot,modules:[{...m,validUntil:null}]},form('2028-01-01T00:00'),now)).toThrow();
  expect(detailPage(snapshot,owner)).toContain('/license-draft?renew=repairs');
 });
});
