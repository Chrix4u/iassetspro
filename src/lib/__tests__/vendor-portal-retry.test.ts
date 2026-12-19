// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {chmodSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPortalRetryStore,hasUnresolvedPortalDelivery} from '../vendor-portal-retry';
const now=new Date('2026-12-19T23:24:00Z');
const prior={receipt:{id:'a'.repeat(64)},fingerprint:'b'.repeat(64),payload:{expiresAt:'2026-12-19T23:23:00Z'}};
const next={...prior,fingerprint:'c'.repeat(64),payload:{expiresAt:'2026-12-19T23:29:00Z'}};
let root:string;
beforeEach(()=>{root=mkdtempSync(join(tmpdir(),'portal-retry-'));chmodSync(root,0o2750);});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
const store=()=>createPortalRetryStore(root,process.getuid!());
describe('portal deferred execution recovery',()=>{
 it('requires a root attestation for each expired unclaimed delivery',()=>{
  const s=store();
  expect(hasUnresolvedPortalDelivery([prior],s.allows,now)).toBe(true);
  s.mark(prior,()=>false,now);
  expect(s.allows(prior,now)).toBe(true);
  expect(hasUnresolvedPortalDelivery([prior],s.allows,now)).toBe(false);
  expect(hasUnresolvedPortalDelivery([prior,next],s.allows,now)).toBe(true);
  expect(s.allows({...prior,fingerprint:'d'.repeat(64)},now)).toBe(false);
 });
 it('never certifies a still-valid or claimed authorization',()=>{
  const s=store();
  expect(()=>s.mark(prior,()=>true,now)).toThrow();
  expect(()=>s.mark(next,()=>false,now)).toThrow();
  expect(hasUnresolvedPortalDelivery([prior],s.allows,now)).toBe(true);
 });
 it('fails closed on an altered or writable attestation',()=>{
  const s=store();s.mark(prior,()=>false,now);
  const path=join(root,prior.receipt.id+'-'+prior.fingerprint+'.json');
  chmodSync(path,0o660);
  expect(()=>s.allows(prior,now)).toThrow();
  chmodSync(path,0o640);
  writeFileSync(path,JSON.stringify({version:1,requestId:prior.receipt.id,fingerprint:prior.fingerprint,expiresAt:next.payload.expiresAt}));
  expect(s.allows(prior,now)).toBe(false);
 });
});
