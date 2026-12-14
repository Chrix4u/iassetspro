// @vitest-environment node
import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {validateDispatchWindow} from '../vendor-dispatch-window';
const release='a'.repeat(40);
const now=new Date('2026-12-14T09:00:00.000Z');
const window={version:1,customerId:'fixture',release,opensAt:'2026-12-14T08:00:00.000Z',closesAt:'2026-12-14T10:00:00.000Z'};
describe('protected scheduled dispatch contract',()=>{
 it('accepts only a current exact customer and release window',()=>expect(validateDispatchWindow(window,'fixture',release,now)).toEqual(window));
 it('rejects closed, future, excessive, foreign and malformed windows',()=>{
  for(const value of [null,{...window,customerId:'other'},{...window,release:'b'.repeat(40)},{...window,opensAt:'2026-12-14T09:30:00.000Z'},{...window,closesAt:now.toISOString()},{...window,closesAt:'2026-12-14T13:00:00.000Z'},{...window,extra:true}])expect(()=>validateDispatchWindow(value,'fixture',release,now)).toThrow();
 });
 it('isolates the worker service from the browser and requires explicit operational inputs',()=>{
  const unit=readFileSync(new URL('../../../ops/vendor-worker/iassetspro-vendor-dispatch@.service',import.meta.url),'utf8');
  for(const s of ['Type=oneshot','ConditionPathExists=/var/lib/iassetspro-vendor-worker/%i/dispatch-window.json','ProtectSystem=strict','NoNewPrivileges=yes','IPAddressDeny=any','IPAddressAllow=localhost','Restart=no','--dispatch-next','ReadWritePaths=/var/lib/iassetspro-vendor-worker/%i/execution-attempts'])expect(unit).toContain(s);
  expect(unit).not.toContain('systemctl stop');expect(unit).not.toContain('ReadWritePaths=/var/lib/iassetspro-vendor-console');expect(unit).not.toContain('[Install]');
  const timer=readFileSync(new URL('../../../ops/vendor-worker/iassetspro-vendor-dispatch@.timer',import.meta.url),'utf8');
  expect(timer).toContain('OnUnitInactiveSec=60s');expect(timer).toContain('Persistent=false');
 });
});
