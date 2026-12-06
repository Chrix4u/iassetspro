import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { approvalSigningBytes, parseApprovalAuthorities, verifyVendorLicenseApproval } from '../vendor-license-approval';
import type { VendorCustomer } from '../vendor-customer-registry';
const requester=generateKeyPairSync('ed25519'),approver=generateKeyPairSync('ed25519');
const key=(pair:typeof requester)=>pair.publicKey.export({format:'der',type:'spki'}).toString('base64');
const rows=[{id:'requester',role:'requester',publicKey:key(requester),customers:{pilot:'actor-1'}},{id:'approver',role:'approver',publicKey:key(approver),customers:{pilot:'actor-2'}}];
const authorities=parseApprovalAuthorities({version:1,authorities:rows});
const customer:VendorCustomer={id:'pilot',companyId:'company-1',database:'pilot_db',hostname:'pilot.example.test',environment:'staging',profile:'full'};
const target={host:'db.example.test',port:5432,database:'pilot_db'};
const now=new Date('2026-12-06T12:00:00.000Z');
const payload={version:1,customerId:'pilot',environment:'staging',hostname:customer.hostname,databaseHost:target.host,databasePort:target.port,manifest:{database:customer.database,companyId:customer.companyId,actorId:'actor-1',reference:'contract-1',changes:[{code:'assets',action:'revoke'}]},planDigest:'a'.repeat(64),issuedAt:'2026-12-06T11:00:00.000Z',expiresAt:'2026-12-06T13:00:00.000Z'};
function envelope(p:unknown=payload){const bytes=approvalSigningBytes(p);return {payload:p,signatures:[{operatorId:'requester',signature:sign(null,bytes,requester.privateKey).toString('base64')},{operatorId:'approver',signature:sign(null,bytes,approver.privateKey).toString('base64')}]};}
const check=(raw:unknown,a=authorities,c=customer,t=target,n=now)=>verifyVendorLicenseApproval(raw,a,c,t,n);
describe('reviewed vendor license handoff',()=>{
 it('accepts two independent real signatures bound to exact reviewed digest and company',()=>{expect(check(envelope())).toMatchObject({digest:payload.planDigest,operators:['approver','requester'],manifest:{actorId:'actor-1',database:'pilot_db'}});});
 it('rejects any modification of signed dates, digest or module changes',()=>{const e=envelope();for(const p of [{...payload,planDigest:'b'.repeat(64)},{...payload,expiresAt:'2026-12-06T14:00:00.000Z'},{...payload,manifest:{...payload.manifest,changes:[{code:'inventory',action:'revoke'}]}}])expect(()=>check({...e,payload:p})).toThrow();});
 it('rejects stale approvals, other database endpoints, environments and fixed pilots',()=>{const e=envelope();expect(()=>check(e,authorities,customer,target,new Date(payload.expiresAt))).toThrow(/validity/);expect(()=>check(e,authorities,customer,{...target,host:'other.example.test'})).toThrow(/target/);expect(()=>check(e,authorities,{...customer,environment:'production'})).toThrow(/target/);expect(()=>check(e,authorities,{...customer,profile:'repairs-pilot'})).toThrow(/target/);});
 it('rejects duplicate keys, duplicate approvals and two requesters',()=>{expect(()=>parseApprovalAuthorities({version:1,authorities:[rows[0],{...rows[1],publicKey:rows[0].publicKey}]})).toThrow(/Duplicate/);const e=envelope();expect(()=>check({...e,signatures:[e.signatures[0],e.signatures[0]]})).toThrow();expect(()=>check(e,parseApprovalAuthorities({version:1,authorities:[rows[0],{...rows[1],role:'requester'}]}))).toThrow();});
 it('rejects unauthorized scope or actor even with correct signatures',()=>{const e=envelope();expect(()=>check(e,parseApprovalAuthorities({version:1,authorities:[rows[0],{...rows[1],customers:{other:'actor-2'}}]}))).toThrow();expect(()=>check(envelope({...payload,manifest:{...payload.manifest,actorId:'other-actor'}}))).toThrow();});
 it('requires bounded validity and refuses malformed keys or ambiguous fields',()=>{expect(()=>envelope({...payload,expiresAt:'2026-12-08T12:00:00.000Z'})).toThrow(/lifetime/);expect(()=>envelope({...payload,unexpected:true})).toThrow();expect(()=>parseApprovalAuthorities({version:1,authorities:[rows[0],{...rows[1],publicKey:'invalid'}]})).toThrow();});
});
