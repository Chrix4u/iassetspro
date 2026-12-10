import {describe,it,expect} from 'vitest';
import {mkdtemp,mkdir,readFile,writeFile,symlink,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {backupHistoryDirectory,createBackupHistory,type BackupEntry} from '../backup-history';
const entry=(id:string):BackupEntry=>({id,date:'2026-12-10T00:00:00.000Z',type:'Manual',size:'1 KB',status:'completed'});
async function fixture(run:(p:string)=>Promise<void>){const p=await mkdtemp(join(tmpdir(),'iassetspro-history-test-'));try{await run(p);}finally{await rm(p,{recursive:true,force:true});}}
describe('persistent backup export history',()=>{
 it('uses the dedicated installation path independent of release and refuses traversal',()=>{expect(backupHistoryDirectory('gtp','/old')).toBe('/var/lib/iassetspro-customers/gtp/app/data');expect(backupHistoryDirectory('gtp','/new')).toBe(backupHistoryDirectory('gtp','/old'));expect(backupHistoryDirectory(undefined,'/legacy')).toBe('/legacy/data');expect(()=>backupHistoryDirectory('../gtp','/old')).toThrow();});
 it('persists and serializes concurrent history appends',()=>fixture(async p=>{const h=createBackupHistory(p,true);expect(await h.read()).toEqual([]);await Promise.all([h.append(entry('1')),h.append(entry('2')),h.append(entry('3'))]);expect((await createBackupHistory(p,true).read()).map(x=>x.id)).toEqual(['3','2','1']);}));
 it('refuses invalid or symlinked history instead of silently resetting it',()=>fixture(async p=>{const f=join(p,'backups.json'),h=createBackupHistory(p,true);await writeFile(f,'invalid',{mode:0o600});await expect(h.append(entry('1'))).rejects.toThrow();expect(await readFile(f,'utf8')).toBe('invalid');const d=join(p,'other');await mkdir(d,{mode:0o700});await symlink(f,join(d,'backups.json'));await expect(createBackupHistory(d,true).read()).rejects.toThrow();}));
 it('requires a private preallocated dedicated directory',()=>fixture(async p=>{await expect(createBackupHistory(join(p,'missing'),true).read()).rejects.toThrow();await chmod(p,0o755);await expect(createBackupHistory(p,true).read()).rejects.toThrow();}));
});
