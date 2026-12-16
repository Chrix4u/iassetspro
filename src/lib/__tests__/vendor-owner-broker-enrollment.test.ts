// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {createHmac} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareIndependentBrokerEnrollment,activateIndependentBrokerEnrollment} from '../vendor-owner-broker-enrollment';
import {createOwnerMfaStore} from '../vendor-owner-mfa-store';
import {createOwnerPasswordStore,validNewOwnerPassword,verifyOwnerPassword} from '../vendor-owner-password-store';
import {parseConsoleOperators} from '../vendor-console-operators';
const now=1800000000000,uid=process.getuid!();
const scope={version:1,ownerId:'fixture-owner',customers:{fixture:'fixture-actor'}},password='F1xTur3!';
function otp(secret:string,t:number){let bits=0,n=0;const bytes:number[]=[];for(const ch of secret){n=(n<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);bits+=5;if(bits>=8){bits-=8;bytes.push((n>>>bits)&255);}}const c=Buffer.alloc(8);c.writeBigUInt64BE(BigInt(Math.floor(t/30000)));const h=createHmac('sha1',Buffer.from(bytes)).update(c).digest();return String((h.readUInt32BE(h[h.length-1]&15)&0x7fffffff)%1000000).padStart(6,'0');}
describe('independent broker offline enrollment',()=>{
 it('creates a scoped private package, proves owner factors and rejects replay or overwrite',()=>{
  const root=mkdtempSync(join(tmpdir(),'iap-independent-owner-'));
  try{
   expect(prepareIndependentBrokerEnrollment(root,uid,scope,password)).toEqual({status:'pending_private_enrollment',ownerId:scope.ownerId});
   const delivery=JSON.parse(readFileSync(join(root,'enrollment-delivery.json'),'utf8'));
   const registry=JSON.parse(readFileSync(join(root,'operators.json'),'utf8'));
   const policy=JSON.parse(readFileSync(join(root,'policy.json'),'utf8'));
   const state=readFileSync(join(root,'mfa',scope.ownerId+'.json'),'utf8');
   const effective=createOwnerPasswordStore(join(root,'passwords'),uid,()=>parseConsoleOperators(registry),8).operators()[0];
   expect(validNewOwnerPassword(password)).toBe(false);expect(validNewOwnerPassword(password,8)).toBe(true);
   expect(verifyOwnerPassword(effective,password)).toBe(false);expect(verifyOwnerPassword(effective,password,8)).toBe(true);expect(verifyOwnerPassword({...effective,mfaGeneration:undefined},password,8)).toBe(false);
   expect(registry.operators[0].customers).toEqual(['fixture']);expect(policy.customers).toEqual(scope.customers);
   expect(state).not.toContain(delivery.secret);expect(readFileSync(join(root,'passwords',scope.ownerId+'.json'),'utf8')).not.toContain(password);
   expect(statSync(join(root,'broker-signing.key')).mode&0o777).toBe(0o600);
   expect(()=>prepareIndependentBrokerEnrollment(root,uid,scope,password)).toThrow();
   const code=otp(delivery.secret,now),store=createOwnerMfaStore(join(root,'mfa'),uid,readFileSync(join(root,'mfa-master.key')));
   expect(store.status(scope.ownerId,delivery.generation).status).toBe('pending');
   expect(()=>activateIndependentBrokerEnrollment(root,uid,'Wrong-Password-2026!',code,now)).toThrow();
   expect(()=>activateIndependentBrokerEnrollment(root,uid,password,'invalid',now)).toThrow();
   expect(activateIndependentBrokerEnrollment(root,uid,password,code,now)).toEqual({status:'active_private_enrollment_not_installed',ownerId:scope.ownerId});
   expect(store.status(scope.ownerId,delivery.generation)).toEqual({status:'active',recoveryRemaining:10});
   expect(()=>activateIndependentBrokerEnrollment(root,uid,password,code,now)).toThrow();
   expect(store.verify(scope.ownerId,delivery.generation,'login',code,now)).toBe(false);
  }finally{rmSync(root,{recursive:true,force:true});}
 });
 it('rejects malformed scope and short passwords before generating files',()=>{const root=mkdtempSync(join(tmpdir(),'iap-independent-invalid-'));try{expect(()=>prepareIndependentBrokerEnrollment(root,uid,{...scope,customers:{}},password)).toThrow();expect(()=>prepareIndependentBrokerEnrollment(root,uid,scope,'Abc123!')).toThrow();}finally{rmSync(root,{recursive:true,force:true});}});
});
