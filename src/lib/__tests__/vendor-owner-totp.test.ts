import {describe,it,expect,vi} from 'vitest';
import {generateOwnerTotpSecret,matchOwnerTotp,verifyOwnerTotpOnce} from '../vendor-owner-totp';
// RFC 6238 Appendix B SHA-1 test key (public fixture), last six digits of published eight-digit codes.
const key='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
describe('owner TOTP verification primitives',()=>{
 it('matches published RFC 6238 SHA-1 vectors, including post-2038 counters',()=>{
  for(const [seconds,code] of [[59,'287082'],[1111111109,'081804'],[1111111111,'050471'],[1234567890,'005924'],[2000000000,'279037'],[20000000000,'353130']] as const)expect(matchOwnerTotp(key,code,seconds*1000,null)).toBe(Math.floor(seconds/30));
 });
 it('accepts one adjacent step only and refuses accepted or older counters',()=>{
  expect(matchOwnerTotp(key,'287082',30_000,null)).toBe(1);
  expect(matchOwnerTotp(key,'287082',60_000,null)).toBe(1);
  expect(matchOwnerTotp(key,'287082',0,null)).toBe(1);
  expect(matchOwnerTotp(key,'287082',90_000,null)).toBeNull();
  expect(matchOwnerTotp(key,'287082',59_000,1)).toBeNull();
  expect(matchOwnerTotp(key,'287082',59_000,2)).toBeNull();
 });
 it('rejects malformed codes, secret material and replay state',()=>{
  for(const code of [287082,' 287082','287082 ','12345','1234567',['287082'],null])expect(matchOwnerTotp(key,code,59_000,null)).toBeNull();
  for(const secret of [key.toLowerCase(),key+'=',key.slice(1),'0'.repeat(32),[key]])expect(()=>matchOwnerTotp(secret,'287082',59_000,null)).toThrow();
  for(const now of [-1,NaN,Infinity,1.5])expect(()=>matchOwnerTotp(key,'287082',now,null)).toThrow();
  for(const last of [-1,NaN,0.5])expect(()=>matchOwnerTotp(key,'287082',59_000,last)).toThrow();
 });
 it('creates independent canonical 160-bit secrets',()=>{
  const secrets=Array.from({length:10},()=>generateOwnerTotpSecret());expect(new Set(secrets).size).toBe(10);for(const secret of secrets)expect(secret).toMatch(/^[A-Z2-7]{32}$/);
 });
 it('requires atomic counter claim and refuses concurrent replay or unavailable storage',async()=>{
  let state:number|null=null;
  const claim=vi.fn(async(expected:number|null,next:number)=>{if(state!==expected)return false;state=next;return true;});
  const results=await Promise.all([verifyOwnerTotpOnce(key,'287082',59_000,null,claim),verifyOwnerTotpOnce(key,'287082',59_000,null,claim)]);
  expect(results.sort()).toEqual([false,true]);expect(state).toBe(1);
  expect(await verifyOwnerTotpOnce(key,'287082',59_000,state,claim)).toBe(false);
  expect(await verifyOwnerTotpOnce(key,'abcdef',59_000,null,claim)).toBe(false);
  expect(claim).toHaveBeenCalledTimes(2);
  await expect(verifyOwnerTotpOnce(key,'287082',59_000,null,async()=>{throw new Error('state unavailable');})).rejects.toThrow();
 });
});
