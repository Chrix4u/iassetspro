import {describe,it,expect} from 'vitest';
import {createOwnerSessions} from '../vendor-console-session';
import type {VendorConsoleOperator} from '../vendor-console-operators';
const operator:VendorConsoleOperator={id:'lightworld',tokenHash:'a'.repeat(64),customers:['gtp']};
const header=(s:string)=>s.split(';')[0];
describe('owner session lifetime and revocation',()=>{
 it('uses opaque sessions and rejects duplicate cookies, changed credentials and revoked users',()=>{const s=createOwnerSessions();const c=header(s.issue(operator));expect(c).not.toContain(operator.tokenHash);expect(s.get(c,[operator])).toEqual(operator);expect(s.get(c+'; '+c,[operator])).toBeNull();expect(s.get(c,[{...operator,tokenHash:'b'.repeat(64)}])).toBeNull();expect(s.get(c,[operator])).toBeNull();const c2=header(s.issue(operator));expect(s.get(c2,[])).toBeNull();});
 it('expires idle and absolute sessions and rotates on new sign-in',()=>{let now=0;const s=createOwnerSessions(()=>now);const c=header(s.issue(operator));now=30*60*1000;expect(s.get(c,[operator])).toBeNull();const a=header(s.issue(operator));const b=header(s.issue(operator,a));expect(s.get(a,[operator])).toBeNull();expect(s.get(b,[operator])).toEqual(operator);for(let i=0;i<16;i++){now+=29*60*1000;expect(s.get(b,[operator])).toEqual(operator);}now+=16*60*1000;expect(s.get(b,[operator])).toBeNull();});
 it('counts and revokes every session for one operator without affecting another operator',()=>{const s=createOwnerSessions();const other={...operator,id:'other',tokenHash:'c'.repeat(64)};const a=header(s.issue(operator)),b=header(s.issue(operator)),c=header(s.issue(other));expect(s.count(operator)).toBe(2);expect(s.count(other)).toBe(1);expect(s.revokeAll(operator)).toContain('Max-Age=0');expect(s.count(operator)).toBe(0);expect(s.get(a,[operator,other])).toBeNull();expect(s.get(b,[operator,other])).toBeNull();expect(s.get(c,[operator,other])).toEqual(other);});

 it('invalidates existing sessions after scope changes and caps each account separately',()=>{
  const s=createOwnerSessions(),a=header(s.issue(operator));expect(s.get(a,[{...operator,commercialCustomers:['gtp']}])).toBeNull();const scoped={...operator,commercialCustomers:['gtp']};const b=header(s.issue(scoped));expect(s.get(b,[{...scoped,commercialRequestCustomers:['gtp']}])).toBeNull();
  const other={...operator,id:'other',tokenHash:'c'.repeat(64)};
  for(let i=0;i<8;i++)s.issue(operator);
  expect(()=>s.issue(operator)).toThrow(/capacity/);expect(s.count(operator)).toBe(8);
  expect(s.get(header(s.issue(other)),[other])).toEqual(other);
 });

});
