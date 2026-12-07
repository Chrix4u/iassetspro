import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {prepareReviewedHandoff} from '../vendor-reviewed-handoff';
import {buildVendorPlan,parseVendorManifest} from '../vendor-entitlement-plan';
import {approvalSigningBytes,parseApprovalAuthorities,verifyVendorLicenseApproval} from '../vendor-license-approval';
import type {VendorCustomer} from '../vendor-customer-registry';
const now=new Date('2026-12-07T12:00:00.000Z');
const customer:VendorCustomer={id:'pilot',companyId:'company-1',database:'pilot_db',hostname:'pilot.example.test',environment:'staging',profile:'full'};
const endpoint={customerId:'pilot',host:'db.example.test',port:5432,database:'pilot_db'};
const manifest={database:'pilot_db',companyId:'company-1',actorId:'actor-1',reference:'contract-1',changes:[{code:'assets',action:'revoke'}]};
const draft={draftOnly:true,customerId:'pilot',environment:'staging',requestedBy:'requester',manifest};
const receipt={version:1,id:createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),createdAt:'2026-12-07T11:00:00.000Z',status:'unsigned',draft};
const preview=JSON.parse(JSON.stringify({mode:'--preview',company:{id:'company-1',companyName:'Fixture'},...buildVendorPlan(parseVendorManifest(manifest),[{id:'m1',code:'assets',isSystemLicensed:true,validFrom:null,validUntil:null,updatedAt:now,companyModules:[]}],now)}));
describe('offline reviewed license handoff',()=>{
 it('round trips a real serialized revoke preview and independent signatures without reintroducing null date fields',()=>{const h=prepareReviewedHandoff(receipt,preview,customer,endpoint,now);expect(h.payload.manifest.changes).toEqual([{code:'assets',action:'revoke'}]);const pairs=[generateKeyPairSync('ed25519'),generateKeyPairSync('ed25519')];const authorities=parseApprovalAuthorities({version:1,authorities:pairs.map((p,i)=>({id:i?'approver':'requester',role:i?'approver':'requester',publicKey:p.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{pilot:i?'actor-2':'actor-1'}}))});const bytes=approvalSigningBytes(h.payload);expect(h.signingFingerprint).toBe(createHash('sha256').update(bytes).digest('hex'));const envelope={payload:h.payload,signatures:pairs.map((p,i)=>({operatorId:i?'approver':'requester',signature:sign(null,bytes,p.privateKey).toString('base64')}))};expect(verifyVendorLicenseApproval(envelope,authorities,customer,endpoint,now,receipt)).toMatchObject({requestId:receipt.id,digest:preview.digest});});
 it('rejects altered preview, changed company and wrong endpoint',()=>{for(const p of [{...preview,digest:'0'.repeat(64)},{...preview,company:{id:'wrong'}},{...preview,entries:[{...preview.entries[0],resetCompany:false}]},{...preview,manifest:{...preview.manifest,reference:'wrong'}}])expect(()=>prepareReviewedHandoff(receipt,p,customer,endpoint,now)).toThrow();expect(()=>prepareReviewedHandoff(receipt,preview,customer,{...endpoint,database:'other'},now)).toThrow();});
 it('rejects stale issue time, fixed profile, altered receipt and invalid lifetime',()=>{expect(()=>prepareReviewedHandoff(receipt,preview,customer,endpoint,new Date('2026-12-07T10:00:00Z'))).toThrow();expect(()=>prepareReviewedHandoff(receipt,preview,{...customer,profile:'repairs-pilot'},endpoint,now)).toThrow();expect(()=>prepareReviewedHandoff({...receipt,id:'0'.repeat(64)},preview,customer,endpoint,now)).toThrow();expect(()=>prepareReviewedHandoff(receipt,preview,customer,endpoint,now,1441)).toThrow();});
});
