// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {randomBytes,createHmac} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,chmodSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareOwnerMfaEnrollment,createOwnerMfaStore} from '../vendor-owner-mfa-store';
function otp(secret:string,now:number){let bits=0,n=0;const bytes:number[]=[];for(const ch of secret){n=(n<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);bits+=5;if(bits>=8){bits-=8;bytes.push((n>>>bits)&255);}}const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));const h=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();return String((h.readUInt32BE(h[h.length-1]&15)&0x7fffffff)%1000000).padStart(6,'0');}
function fixture(fn:(root:string,key:Buffer,p:ReturnType<typeof prepareOwnerMfaEnrollment>)=>void){const root=mkdtempSync(join(tmpdir(),'owner-mfa-fixture-')),key=randomBytes(32),p=prepareOwnerMfaEnrollment('owner',key);try{writeFileSync(join(root,'owner.json'),p.stateBytes,{mode:0o600});fn(root,key,p);}finally{rmSync(root,{recursive:true,force:true});}}
const now=1800000000000,uid=process.getuid!();
describe('durable encrypted owner MFA state',()=>{
 it('requires proof of enrollment, persists accepted counters across store restart and denies replay',()=>fixture((root,key,p)=>{
  const a=createOwnerMfaStore(root,uid,key),code=otp(p.delivery.secret,now);
  expect(a.status('owner',p.generation)).toEqual({status:'pending',recoveryRemaining:10});
  expect(a.verify('owner',p.generation,'login',code,now)).toBe(false);
  expect(a.verify('owner',p.generation,'recover',p.delivery.recoveryCodes[0],now)).toBe(false);
  expect(a.verify('owner',p.generation,'enroll',code,now)).toBe(true);
  const b=createOwnerMfaStore(root,uid,key);expect(b.status('owner',p.generation).status).toBe('active');
  expect(b.verify('owner',p.generation,'login',code,now)).toBe(false);expect(b.verify('owner',p.generation,'enroll',otp(p.delivery.secret,now+30000),now+30000)).toBe(false);
  expect(b.verify('owner',p.generation,'login',otp(p.delivery.secret,now+30000),now+30000)).toBe(true);
  expect(a.verify('owner',p.generation,'login',otp(p.delivery.secret,now+30000),now+30000)).toBe(false);
  const data=readFileSync(join(root,'owner.json'),'utf8');expect(data).not.toContain(p.delivery.secret);for(const c of p.delivery.recoveryCodes)expect(data).not.toContain(c);
 }));
 it('consumes recovery codes exactly once without resetting the accepted TOTP counter',()=>fixture((root,key,p)=>{
  const a=createOwnerMfaStore(root,uid,key),code=otp(p.delivery.secret,now);expect(a.verify('owner',p.generation,'enroll',code,now)).toBe(true);
  const recovery=p.delivery.recoveryCodes[0];expect(a.verify('owner',p.generation,'recover',recovery)).toBe(true);
  const b=createOwnerMfaStore(root,uid,key);expect(b.verify('owner',p.generation,'recover',recovery)).toBe(false);expect(b.verify('owner',p.generation,'login',code,now)).toBe(false);expect(b.status('owner',p.generation).recoveryRemaining).toBe(9);
 }));
 it('fails closed for wrong key, generation, identity, tampered envelope or missing state',()=>fixture((root,key,p)=>{
  const a=createOwnerMfaStore(root,uid,key);expect(()=>a.status('owner','a'.repeat(32))).toThrow();expect(()=>createOwnerMfaStore(root,uid,randomBytes(32)).status('owner',p.generation)).toThrow();
  writeFileSync(join(root,'other.json'),p.stateBytes,{mode:0o600});expect(()=>a.status('other',p.generation)).toThrow();expect(()=>a.status('missing',p.generation)).toThrow();
  const bad=JSON.parse(p.stateBytes.toString());bad.tag='0'.repeat(32);writeFileSync(join(root,'owner.json'),JSON.stringify(bad));expect(()=>a.status('owner',p.generation)).toThrow();
 }));
 it('refuses busy lock, unsafe permissions and symlink state',()=>fixture((root,key,p)=>{
  const a=createOwnerMfaStore(root,uid,key);mkdirSync(join(root,'.lock-owner'));expect(a.verify('owner',p.generation,'enroll',otp(p.delivery.secret,now),now)).toBe(false);
  chmodSync(join(root,'owner.json'),0o644);expect(()=>a.status('owner',p.generation)).toThrow();
  symlinkSync(join(root,'owner.json'),join(root,'alias.json'));expect(()=>a.status('alias',p.generation)).toThrow();
 }));
});
