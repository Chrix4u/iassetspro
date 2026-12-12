import {describe,it,expect} from 'vitest';
import {generateKeyPairSync,sign} from 'node:crypto';
import {commercialApprovalContext,commercialApprovalSigningBytes,parseCommercialAuthorities,verifyCommercialApproval} from '../vendor-commercial-approval';
import {prepareCommercialAppend} from '../vendor-commercial-append';
import type {CommercialEvent} from '../vendor-commercial-journal';
const now=new Date('2026-12-12T12:00:00.000Z'),customers=new Set(['pilot','other']);
const event:CommercialEvent={id:'p1',kind:'price',actor:'requester',at:'2026-12-12T11:00:00.000Z',packageId:'repairs',priceId:'v1',currency:'GHS',amount:12000,modules:['repairs']};
const pair=()=>generateKeyPairSync('ed25519'),requester=pair(),approver=pair(),alternate=pair();
const authority=(id:string,role:string,key:ReturnType<typeof pair>,scopes=['catalog','customer:pilot'])=>({id,role,publicKey:key.publicKey.export({format:'der',type:'spki'}).toString('base64'),scopes});
const raw={version:1,ledgerId:'fixture-ledger',authorities:[authority('requester','requester',requester),authority('approver','approver',approver),authority('alternate','requester',alternate)]};
const registry=parseCommercialAuthorities(raw),context=commercialApprovalContext(Buffer.from('fixture-registry'),Buffer.from(JSON.stringify(raw)));
const review=prepareCommercialAppend(Buffer.from('[]'),event,customers,'requester','fixture-review',now).review;
const payload={version:1,ledgerId:raw.ledgerId,contextSha256:context,reviewDigest:review.reviewDigest,scope:'catalog',actor:'requester',issuedAt:'2026-12-12T11:00:00.000Z',expiresAt:'2026-12-12T13:00:00.000Z'};
const signature=(operatorId:string,key:ReturnType<typeof pair>,p:unknown=payload)=>({operatorId,signature:sign(null,commercialApprovalSigningBytes(p),key.privateKey).toString('base64')});
const approved={payload,signatures:[signature('requester',requester),signature('approver',approver)]};
describe('independent commercial approval',()=>{
 it('accepts exact current digest with two distinct authorized signatures',()=>{expect(verifyCommercialApproval(approved,registry,context,review,event,now)).toMatchObject({operators:['approver','requester'],expiresAt:payload.expiresAt});});
 it('rejects changed ledger, registry, journal, actor, event or approval scope',()=>{
  const changed=prepareCommercialAppend(Buffer.from('[ ]'),event,customers,'requester','fixture-review',now).review;
  expect(()=>verifyCommercialApproval(approved,registry,context,changed,event,now)).toThrow();
  expect(()=>verifyCommercialApproval(approved,registry,commercialApprovalContext(Buffer.from('other-registry'),Buffer.from(JSON.stringify(raw))),review,event,now)).toThrow();
  expect(()=>verifyCommercialApproval(approved,{...registry,ledgerId:'other'},context,review,event,now)).toThrow();
  expect(()=>verifyCommercialApproval(approved,registry,context,review,{...event,actor:'other'},now)).toThrow();
  const wrong={...payload,scope:'customer:pilot'};expect(()=>verifyCommercialApproval({payload:wrong,signatures:[signature('requester',requester,wrong),signature('approver',approver,wrong)]},registry,context,review,event,now)).toThrow();
 });
 it('rejects unsigned, tampered, duplicate, same-role and wrong requester approvals',()=>{
  for(const signatures of [[],[approved.signatures[0]],[approved.signatures[0],approved.signatures[0]],[signature('requester',requester),signature('alternate',alternate)],[signature('alternate',alternate),signature('approver',approver)],[signature('requester',alternate),signature('approver',approver)]])expect(()=>verifyCommercialApproval({payload,signatures},registry,context,review,event,now)).toThrow();
  expect(()=>verifyCommercialApproval({...approved,payload:{...payload,expiresAt:'2026-12-12T14:00:00.000Z'}},registry,context,review,event,now)).toThrow();
 });
 it('rejects expired or future approval and out-of-scope authorities',()=>{
  for(const t of ['2026-12-12T10:59:59.999Z','2026-12-12T13:00:00.000Z'])expect(()=>verifyCommercialApproval(approved,registry,context,review,event,new Date(t))).toThrow();
  const limited=parseCommercialAuthorities({...raw,authorities:[raw.authorities[0],authority('approver','approver',approver,['customer:other'])]});
  expect(()=>verifyCommercialApproval(approved,limited,context,review,event,now)).toThrow();
  expect(()=>parseCommercialAuthorities({...raw,authorities:[raw.authorities[0],authority('approver','approver',requester)]})).toThrow();
  expect(()=>commercialApprovalSigningBytes({...payload,expiresAt:'2026-12-14T00:00:00.000Z'})).toThrow();
 });
 it('binds a customer transaction to its exact customer scope',()=>{
  const price=event,subscription:CommercialEvent={id:'sub',kind:'subscription',actor:'requester',at:event.at,customerId:'pilot',subscriptionId:'s1',priceId:'v1',startsAt:event.at,endsAt:'2027-12-12T00:00:00.000Z'};
  const r=prepareCommercialAppend(Buffer.from(JSON.stringify([price])),subscription,customers,'requester','fixture-review',now).review;
  const p={...payload,reviewDigest:r.reviewDigest,scope:'customer:pilot'};
  expect(verifyCommercialApproval({payload:p,signatures:[signature('requester',requester,p),signature('approver',approver,p)]},registry,context,r,subscription,now).operators).toEqual(['approver','requester']);
 });
});
