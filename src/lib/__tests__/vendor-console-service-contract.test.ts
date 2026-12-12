// @vitest-environment node
import {readFileSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
const unit=readFileSync(new URL('../../../ops/vendor-console/iassetspro-vendor-console.service',import.meta.url),'utf8');
describe('private vendor service deployment contract',()=>{
 it('requires a dedicated non-root account and standalone runtime outside customer releases',()=>{expect(unit).toContain('User=iassetspro-vendor\nGroup=iassetspro-vendor');expect(unit).toContain('WorkingDirectory=/opt/iassetspro-vendor-console/current');expect(unit).not.toContain('/home/lightworld/webapps');});
 it('runs mandatory preflight and prevents automatic environment loading',()=>{expect(unit).toContain('ExecStartPre=/usr/local/bin/bun --no-env-file scripts/vendor-console.js /var/lib/iassetspro-vendor-console 8789 --check');expect(unit).toContain('ExecStart=/usr/local/bin/bun --no-env-file scripts/vendor-console.js /var/lib/iassetspro-vendor-console 8789');expect(unit).toContain('UnsetEnvironment=DATABASE_URL DIRECT_URL REDIS_URL AUTH_SECRET JWT_SECRET NEXTAUTH_SECRET');});
 it('protects runtime and private configuration and bounds process privileges',()=>{for(const value of ['ProtectSystem=strict','ProtectHome=true','NoNewPrivileges=true','InaccessiblePaths=-/etc/lightworld -/var/lib/iassetspro','ReadWritePaths=/var/lib/iassetspro-vendor-console/requests','ReadWritePaths=-/var/lib/iassetspro-vendor-console/mfa','ReadOnlyPaths=/var/lib/iassetspro-vendor-console','UMask=0077','CapabilityBoundingSet=','MemoryMax=512M','StartLimitBurst=3'])expect(unit).toContain(value);});
});
