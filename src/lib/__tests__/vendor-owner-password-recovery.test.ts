import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {prepareOwnerPasswordRecovery} from '../vendor-owner-password-recovery';
import {parseConsoleOperators,authenticateConsoleOperator} from '../vendor-console-operators';
import {createOwnerSessions} from '../vendor-console-session';
const token='a'.repeat(64),hash=createHash('sha256').update(token).digest('hex');
const owner={id:'fixture',tokenHash:hash,customers:['pilot'],requesterActors:{pilot:'actor'},reviewCustomers:['pilot'],commercialCustomers:['pilot'],mfaGeneration:'c'.repeat(32)};
const other={id:'other',tokenHash:'b'.repeat(64),customers:'all'};
const raw={version:1,operators:[owner,other]},baseline=Buffer.from(JSON.stringify(raw));
describe('offline owner password recovery candidate',()=>{
 it('changes only the reviewed credential hash and preserves all scopes, other identities and MFA',()=>{
  const p=prepareOwnerPasswordRecovery(baseline,'fixture','verified-reference'),next=JSON.parse(p.bytes.toString());
  expect(next).toEqual({version:1,operators:[{...owner,tokenHash:createHash('sha256').update(p.delivery.password).digest('hex')},other]});
  expect(p.delivery.password).toMatch(/^[a-f0-9]{64}$/);expect(p.delivery.mfaStillRequired).toBe(true);expect(p.delivery.password).not.toBe(token);
  expect(JSON.stringify(p.review)).not.toContain(p.delivery.password);expect(p.bytes.toString()).not.toContain(p.delivery.password);expect(JSON.parse(baseline.toString())).toEqual(raw);
 });
 it('refuses malformed identity, registry and review reference',()=>{
  for(const id of ['missing','../owner',''])expect(()=>prepareOwnerPasswordRecovery(baseline,id,'ref')).toThrow();
  expect(()=>prepareOwnerPasswordRecovery(baseline,'fixture','')).toThrow();expect(()=>prepareOwnerPasswordRecovery(Buffer.from('{}'),'fixture','ref')).toThrow();
 });
 it('invalidates old credentials and sessions without removing MFA',()=>{
  const p=prepareOwnerPasswordRecovery(baseline,'fixture','ref'),next=parseConsoleOperators(JSON.parse(p.bytes.toString()));
  const auth=(secret:string)=>'Basic '+Buffer.from('fixture:'+secret).toString('base64');
  expect(authenticateConsoleOperator(auth(token),next)).toBeNull();
  expect(authenticateConsoleOperator(auth(p.delivery.password),next)?.mfaGeneration).toBe(owner.mfaGeneration);
  const sessions=createOwnerSessions(),old=sessions.issue(parseConsoleOperators(raw)[0]).split(';')[0];
  expect(sessions.get(old,next)).toBeNull();
 });
});
