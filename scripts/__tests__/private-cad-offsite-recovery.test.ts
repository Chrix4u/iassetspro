import {describe,it,expect} from 'vitest';
import {validateRemoteRepository,validateSnapshot,findReplica} from '../smart-anatomy/replicate-private-cad-offsite.mjs';
const id='a'.repeat(64),tree='b'.repeat(64),replicaId='c'.repeat(64);
const source={id,tree,time:'2026-11-28T12:00:00Z',paths:['/var/lib/iassetspro/private-cad'],tags:['iassetspro-private-cad','local-encrypted-interim']};
describe('operator-only private CAD offsite recovery controls',()=>{
 it('requires an explicit nonlocal SFTP repository and rejects URL credentials and paths',()=>{
   expect(validateRemoteRepository('sftp:backup@backup.example.net:/srv/repository','this-host')).toBe(true);
   for(const target of ['/local/path','sftp:backup@localhost:/repo','sftp:backup@127.0.0.1:/repo','sftp:backup@this-host:/repo','sftp:backup@vps.lightworldtech.com:/repo','sftp:backup:secret@host:/repo','sftp:backup@host:/x/../repo','sftp:backup@host:/','sftp:backup@host:/repo;echo secret','https://example.net/repo']){
     expect(()=>validateRemoteRepository(target,'this-host')).toThrow();
   }
 });
 it('permits only dedicated CAD and preexisting synthetic drill snapshots',()=>{
   expect(validateSnapshot(source,id,'cad')).toBe(true);
   expect(()=>validateSnapshot(source,id,'drill')).toThrow();
   const drill={...source,paths:['/var/lib/iassetspro/restore-drill.ABC123/source'],tags:['iassetspro-cad-restore-drill-20261127-203055']};
   expect(validateSnapshot(drill,id,'drill')).toBe(true);
   for(const altered of [{...source,paths:['/']},{...source,paths:['/etc','/var/lib/iassetspro/private-cad']},{...source,tags:['other']},{...source,id:replicaId},{...source,tree:'bad'}]){
     expect(()=>validateSnapshot(altered,id,'cad')).toThrow();
   }
 });
 it('requires a unique replicated source identity, matching tree, timestamp, paths and tags',()=>{
   const replica={...source,id:replicaId,original:id};
   expect(findReplica([replica],source)).toEqual(replica);
   for(const rows of [[],[{...replica,tree:'d'.repeat(64)}],[{...replica,original:'d'.repeat(64)}],[{...replica,paths:['/other']}],[{...replica,tags:[]}],[replica,replica]]){
     expect(()=>findReplica(rows,source)).toThrow();
   }
 });
});
