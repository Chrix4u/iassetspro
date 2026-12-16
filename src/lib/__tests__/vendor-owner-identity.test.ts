// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {generateKeyPairSync} from 'node:crypto';
import {createOwnerIdentityAuthority} from '../vendor-owner-identity';
import {brokerCredentialRevision} from '../vendor-owner-broker';
import {verifyOwnerPassword} from '../vendor-owner-password-store';
import type {VendorConsoleOperator} from '../vendor-console-operators';
import type {OwnerAuthorizationPolicy} from '../vendor-owner-authorization';
vi.mock('../vendor-owner-password-store',()=>({verifyOwnerPassword:vi.fn(()=>true)}));
function setup(){
 vi.mocked(verifyOwnerPassword).mockReset().mockReturnValue(true);
 const operator:VendorConsoleOperator={id:'owner',tokenHash:'a'.repeat(64),customers:['fixture'],requesterActors:{fixture:'actor'},passwordManagement:true,passwordVerifier:{salt:'fixture',verifier:'fixture'},mfaGeneration:'b'.repeat(32)};
 const policy:OwnerAuthorizationPolicy={brokerId:'fixture',ownerId:operator.id,key:generateKeyPairSync('ed25519').publicKey,revision:'c'.repeat(64),credentialRevision:brokerCredentialRevision(operator),customers:{fixture:'actor'}};
 let time=Date.parse('2026-12-16T12:00:00Z');
 const mfa={status:vi.fn(()=>({status:'active' as 'active'|'pending',recoveryRemaining:10})),verify:vi.fn(()=>true)};
 const auth=createOwnerIdentityAuthority({operator:()=>operator,policy:()=>policy,mfa,now:()=>new Date(time)});
 const input={username:operator.id,password:'fixture',factor:'123456'};
 return {auth,operator,policy,mfa,input,advance:(ms:number)=>{time+=ms;}};
}
describe('independent owner identity session authority',()=>{
 it('requires password and current MFA and exposes only session evidence to trusted code',()=>{
  const f=setup();expect(f.auth.get('a'.repeat(64))).toBeNull();
  vi.mocked(verifyOwnerPassword).mockReturnValue(false);expect(f.auth.signIn(f.input)).toBeNull();
  vi.mocked(verifyOwnerPassword).mockReturnValue(true);f.mfa.verify.mockReturnValue(false);expect(f.auth.signIn(f.input)).toBeNull();
  f.mfa.verify.mockReturnValue(true);const secret=f.auth.signIn(f.input)!;
  expect(secret).toMatch(/^[a-f0-9]{64}$/);const session=f.auth.get(secret)!;
  expect(session).toMatchObject({ownerId:'owner',authentication:'login',policyRevision:f.policy.revision});
  expect(session.binding).not.toBe(secret);expect(session).not.toHaveProperty('password');expect(session).not.toHaveProperty('tokenHash');
  session.ownerId='changed';expect(f.auth.get(secret)?.ownerId).toBe('owner');
 });
 it('invalidates replaced, revoked and expired sessions',()=>{
  const f=setup();const a=f.auth.signIn(f.input)!,b=f.auth.signIn(f.input)!;
  expect(f.auth.get(a)).toBeNull();expect(f.auth.get(b)).not.toBeNull();
  f.auth.revoke(b);expect(f.auth.get(b)).toBeNull();const c=f.auth.signIn(f.input)!;
  f.advance(600000);expect(f.auth.get(c)).toBeNull();
 });
 it('invalidates current sessions when policy, credentials or MFA change',()=>{
  const f=setup();const a=f.auth.signIn(f.input)!;f.policy.revision='d'.repeat(64);expect(f.auth.get(a)).toBeNull();
  const b=f.auth.signIn(f.input)!;f.operator.tokenHash='e'.repeat(64);expect(f.auth.get(b)).toBeNull();
  f.policy.credentialRevision=brokerCredentialRevision(f.operator);const c=f.auth.signIn(f.input)!;
  f.mfa.status.mockReturnValue({status:'pending',recoveryRemaining:10});expect(f.auth.get(c)).toBeNull();expect(f.auth.signIn(f.input)).toBeNull();
 });
 it('refuses recovered-code shapes and rate-limits failed sign-ins',()=>{
  const f=setup();for(let i=0;i<5;i++)expect(f.auth.signIn({...f.input,factor:'recovery-code'})).toBeNull();
  expect(f.auth.signIn(f.input)).toBeNull();expect(f.mfa.verify).not.toHaveBeenCalled();
  f.advance(60000);expect(f.auth.signIn(f.input)).not.toBeNull();
 });
});
