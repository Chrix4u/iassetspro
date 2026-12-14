// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {chmodSync,chownSync,mkdtempSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readProtectedInboxHandoff} from '../vendor-protected-inbox';
const draft={draftOnly:true,customerId:'fixture',environment:'staging',requestedBy:'requester',manifest:{database:'fixture_db',companyId:'company',actorId:'actor',reference:'fixture',changes:[{code:'assets',action:'revoke'}]}};
const requestId=createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),fingerprint='a'.repeat(64);
const handoff={version:1,receipt:{version:1,id:requestId,createdAt:'2026-12-14T08:00:00.000Z',status:'unsigned',draft},envelope:{fixture:true},fingerprint,submittedAt:'2026-12-14T09:00:00.000Z',submittedBy:'requester',expiresAt:'2026-12-14T10:00:00.000Z'};
function fixture(run:(root:string,uid:number,file:string)=>void){
 const root=mkdtempSync(join(tmpdir(),'iap-protected-inbox-')),uid=process.getuid!()||65534,file=join(root,requestId+'-'+fingerprint+'.json');
 try{writeFileSync(file,JSON.stringify(handoff),{mode:0o600});if(process.getuid!()===0){chownSync(root,uid,uid);chownSync(file,uid,uid);}run(root,uid,file);}finally{rmSync(root,{recursive:true,force:true});}
}
describe('protected signed handoff inbox transport',()=>{
 it('reads only an exact private job, leaving signature verification to the executor',()=>fixture((root,uid)=>expect(readProtectedInboxHandoff(root,uid,requestId,fingerprint)).toEqual(handoff)));
 it('rejects wrong directory ownership, insecure modes, traversal and unexpected job identity',()=>fixture((root,uid,file)=>{
  expect(()=>readProtectedInboxHandoff(root,uid+1,requestId,fingerprint)).toThrow();
  expect(()=>readProtectedInboxHandoff(root,uid,'../fixture',fingerprint)).toThrow();
  chmodSync(file,0o644);expect(()=>readProtectedInboxHandoff(root,uid,requestId,fingerprint)).toThrow();
  chmodSync(file,0o600);writeFileSync(file,JSON.stringify({...handoff,fingerprint:'b'.repeat(64)}));expect(()=>readProtectedInboxHandoff(root,uid,requestId,fingerprint)).toThrow();
 }));
 it('never follows a symbolic link in place of a handoff',()=>fixture((root,uid,file)=>{
  rmSync(file);symlinkSync('/dev/null',file);expect(()=>readProtectedInboxHandoff(root,uid,requestId,fingerprint)).toThrow();
 }));
});
