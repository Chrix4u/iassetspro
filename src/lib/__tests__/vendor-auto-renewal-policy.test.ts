import {describe,it,expect} from 'vitest';
import {generateKeyPairSync,sign} from 'node:crypto';
import {autoRenewalPolicySigningBytes,verifyAutoRenewalPolicy} from '../vendor-auto-renewal-policy';
const now=new Date('2027-01-01T12:00:00.000Z');
const requester=generateKeyPairSync('ed25519'),approver=generateKeyPairSync('ed25519');
const authorities={requester:{id:'commercial-owner',key:requester.publicKey},approver:{id:'independent-owner',key:approver.publicKey}};
const policy={version:1,revision:'renewal-auto-2027-01',environment:'test',provider:'paystack',customerId:'customer',companyId:'company',actorId:'fixture-actor',currency:'GHS',maxAmountMinor:10000,allowedModules:['assets','repairs'],allowedMonths:[1,3,6,12],issuedAt:'2027-01-01T00:00:00.000Z',expiresAt:'2027-01-02T00:00:00.000Z'};
function envelope(input=policy){const bytes=autoRenewalPolicySigningBytes(input);return{policy:input,signatures:[{id:authorities.requester.id,signature:sign(null,bytes,requester.privateKey).toString('base64')},{id:authorities.approver.id,signature:sign(null,bytes,approver.privateKey).toString('base64')} ]};}
const context={customerId:'customer',companyId:'company',actorId:'fixture-actor',environment:'test',provider:'paystack',currency:'GHS',amountMinor:5000,modules:['repairs','assets'],months:3,policyRevision:'renewal-auto-2027-01'};
describe('preapproved automatic payment-and-renewal authority',()=>{
 it('requires two distinct signers and exact bounded policy scope',()=>{
  expect(verifyAutoRenewalPolicy(envelope(),authorities,context,now)).toMatchObject({revision:policy.revision,environment:'test'});
  expect(()=>verifyAutoRenewalPolicy({...envelope(),signatures:[envelope().signatures[0],envelope().signatures[0]]},authorities,context,now)).toThrow();
  expect(()=>verifyAutoRenewalPolicy(envelope(),{...authorities,approver:{id:authorities.approver.id,key:requester.publicKey}},context,now)).toThrow();
  expect(()=>verifyAutoRenewalPolicy({...envelope(),policy:{...policy,maxAmountMinor:999999}},authorities,context,now)).toThrow();
 });
 it('rejects wrong customer, actor, environment, price, modules, term and expired approval',()=>{
  for(const wrong of [{customerId:'other'},{companyId:'other'},{actorId:'other'},{environment:'live'},{amountMinor:10001},{currency:'USD'},{modules:['core']},{months:24},{policyRevision:'other'}])expect(()=>verifyAutoRenewalPolicy(envelope(),authorities,{...context,...wrong},now)).toThrow();
  expect(()=>verifyAutoRenewalPolicy(envelope(),authorities,context,new Date('2027-01-03Z'))).toThrow();
 });
 it('does not permit real production or an unconstrained policy',()=>{
  expect(()=>autoRenewalPolicySigningBytes({...policy,environment:'live'})).toThrow();
  for(const wrong of [{allowedModules:[]},{allowedMonths:[0]},{allowedModules:['core']},{maxAmountMinor:0},{expiresAt:'2029-01-01T00:00:00.000Z'}])expect(()=>autoRenewalPolicySigningBytes({...policy,...wrong})).toThrow();
 });
});
