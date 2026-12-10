import {describe,it,expect} from 'vitest';
import {mkdtempSync,writeFileSync,symlinkSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {prepareCustomerInstallation} from '../customer-installation-plan';
import {reviewColdBackup,hashPrivateBackup,buildBackupManifest} from '../customer-backup';
import {parseRecoveryManifest,recoveryKinds} from '../customer-recovery-evidence';
const p=prepareCustomerInstallation({version:1,customerId:'fixture',hostname:'fixture.example.test',environment:'staging',release:'a'.repeat(40),databasePort:5432,appPort:3101,redisPort:6401,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[5432],reservedPaths:[],serviceNames:[],osAccounts:[]});
describe('customer cold backup review and file evidence',()=>{
 it('binds dedicated database, storage and services to reviewed installation',()=>{const r=reviewColdBackup(p,'b'.repeat(64),1000);expect(r.database).toBe(p.allocation.bootstrap.database);expect(r.services).toEqual([p.allocation.app.service,p.allocation.redis.service]);expect(reviewColdBackup(p,'b'.repeat(64),2000).backupDigest).not.toBe(r.backupDigest);expect(()=>reviewColdBackup(p,'bad',1)).toThrow();});
 it('hashes real private artifacts, refuses symlinks and nonprivate files',async()=>{const root=mkdtempSync(join(tmpdir(),'ia-backup-fixture-'));try{const f=join(root,'fixture.dump');writeFileSync(f,'fixture',{mode:0o600});expect(await hashPrivateBackup(f,process.getuid!())).toEqual({sha256:createHash('sha256').update('fixture').digest('hex'),bytes:7});symlinkSync(f,join(root,'link'));await expect(hashPrivateBackup(join(root,'link'),process.getuid!())).rejects.toThrow();chmodSync(f,0o644);await expect(hashPrivateBackup(f,process.getuid!())).rejects.toThrow(/private/i);}finally{rmSync(root,{recursive:true,force:true});}});
 it('builds artifact-bound manifest without claiming restore success',()=>{const m=buildBackupManifest(p,recoveryKinds.map(kind=>({kind,sha256:'c'.repeat(64),bytes:100})),new Date('2026-12-10T00:00:00Z'));expect(parseRecoveryManifest(m,p)).toEqual(m);expect(m).not.toHaveProperty('status');});
});
