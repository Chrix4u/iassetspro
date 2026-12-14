// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {mkdtempSync,chmodSync,chownSync,rmSync,writeFileSync,symlinkSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequestLedger} from '../vendor-request-ledger';
import {readProtectedReceipt} from '../vendor-protected-receipt';
describe('protected read of saved unsigned receipt',()=>{
 it('checks exact identity and file metadata, refuses tampering and links',()=>{
  const root=mkdtempSync(join(tmpdir(),'iap-protected-receipt-')),actual=process.getuid!(),uid=actual===0?65534:actual;
  try{
   const ledger=createRequestLedger(root,actual);
   const receipt=ledger.submit({draftOnly:true,customerId:'fixture',environment:'staging',requestedBy:'owner',manifest:{database:'fixture_db',companyId:'company',actorId:'actor',reference:'fixture',changes:[{code:'assets',action:'revoke'}]}});
   const path=join(root,receipt.id+'.json');if(actual===0){chownSync(root,uid,uid);chownSync(path,uid,uid);}
   expect(readProtectedReceipt(root,uid,receipt.id)).toEqual(receipt);
   expect(()=>readProtectedReceipt(root,uid,'../other')).toThrow();
   chmodSync(path,0o644);expect(()=>readProtectedReceipt(root,uid,receipt.id)).toThrow();chmodSync(path,0o600);
   writeFileSync(path,JSON.stringify({...receipt,draft:{...receipt.draft,requestedBy:'foreign'}}));
   expect(()=>readProtectedReceipt(root,uid,receipt.id)).toThrow();
   unlinkSync(path);symlinkSync('/dev/null',path);expect(()=>readProtectedReceipt(root,uid,receipt.id)).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
 });
});
