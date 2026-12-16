// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {generateKeyPairSync} from 'node:crypto';
import {issueOwnerGatewayProof,createOwnerGatewayProofVerifier} from '../vendor-owner-gateway-proof';
const start=Date.parse('2026-12-16T12:00:00Z');
const session={ownerId:'owner',binding:'a'.repeat(64),credentialRevision:'b'.repeat(64),policyRevision:'c'.repeat(64),authentication:'login' as const,expiresAt:new Date(start+60000).toISOString()};
describe('private gateway proof',()=>{
 it('binds the owner to one exact method and path, with one-time consumption',()=>{
  const key=generateKeyPairSync('ed25519'),check=createOwnerGatewayProofVerifier(key.publicKey,()=>start);
  const proof=issueOwnerGatewayProof(key.privateKey,session,'GET','/customer/gtp?view=1',start);
  expect(check(proof,'POST','/customer/gtp?view=1')).toBeNull();
  expect(check(proof,'GET','/customer/other?view=1')).toBeNull();
  expect(check(proof,'GET','/customer/gtp?view=2')).toBeNull();
  expect(check(proof,'GET','/customer/gtp?view=1')).toBe('owner');
  expect(check(proof,'GET','/customer/gtp?view=1')).toBeNull();
 });
 it('rejects foreign keys, altered proof, malformed tokens and expired or future proof',()=>{
  const key=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');let now=start;
  const check=createOwnerGatewayProofVerifier(key.publicKey,()=>now),proof=issueOwnerGatewayProof(key.privateKey,session,'GET','/overview',start);
  expect(check(issueOwnerGatewayProof(other.privateKey,session,'GET','/overview',start),'GET','/overview')).toBeNull();
  const [p,s]=proof.split('.');expect(check(p+'.'+(s[0]==='A'?'B':'A')+s.slice(1),'GET','/overview')).toBeNull();
  expect(check('owner','GET','/overview')).toBeNull();
  now=start-1;expect(check(proof,'GET','/overview')).toBeNull();
  now=start+10000;expect(check(proof,'GET','/overview')).toBeNull();
  expect(()=>issueOwnerGatewayProof(key.privateKey,session,'GET','//foreign',start)).toThrow();
  expect(()=>issueOwnerGatewayProof(key.privateKey,session,'GET','/overview',start+60000)).toThrow();
 });
});
