// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {chmodSync,mkdtempSync,readFileSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequestLedger} from '../vendor-request-ledger';
import type {VendorCustomer} from '../vendor-customer-registry';
import type {VendorConsoleOperator} from '../vendor-console-operators';
const customer:VendorCustomer={id:'pilot',companyId:'company-1',database:'pilot_db',hostname:'pilot.example.test',environment:'staging',profile:'full'};
const requester:VendorConsoleOperator={id:'operator',tokenHash:'a'.repeat(64),customers:['pilot'],requesterActors:{pilot:'actor'}};
const inspector:VendorConsoleOperator={id:'reviewer',tokenHash:'b'.repeat(64),customers:'all'};
const draft={draftOnly:true,customerId:'pilot',environment:'staging',requestedBy:'operator',manifest:{database:'pilot_db',companyId:'company-1',actorId:'actor',reference:'contract',changes:[{code:'repairs',action:'revoke'}]}};
let dir:string;const uid=process.getuid!();
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),'vendor-ledger-fixture-'));});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
describe('persistent unsigned request register',()=>{
 it('persists stable idempotent receipts across service restarts and refuses mismatched access',()=>{const a=createRequestLedger(dir,uid);const first=a.submit(draft);const b=createRequestLedger(dir,uid);expect(b.submit(draft)).toEqual(first);expect(b.list(customer,requester)).toEqual([first]);expect(b.get(first.id,customer,inspector)).toBeNull();expect(b.get(first.id,customer,{...inspector,reviewCustomers:['pilot']})).toEqual(first);expect(b.get(first.id,{...customer,companyId:'different'},requester)).toBeNull();expect(b.get(first.id,customer,{...requester,requesterActors:{pilot:'new-actor'}})).toBeNull();});
 it('refuses tampering, untrusted fields and insecure directory modes',()=>{const ledger=createRequestLedger(dir,uid);const receipt=ledger.submit(draft);expect(()=>ledger.submit({...draft,status:'approved'})).toThrow();const file=join(dir,receipt.id+'.json');const copy=JSON.parse(readFileSync(file,'utf8'));copy.draft.manifest.reference='different';writeFileSync(file,JSON.stringify(copy));expect(()=>ledger.list(customer,requester)).toThrow(/mismatch/);chmodSync(dir,0o755);expect(()=>createRequestLedger(dir,uid)).toThrow(/Private/);});
 it('refuses symlinked receipts and traversal IDs',()=>{const ledger=createRequestLedger(dir,uid);const key='c'.repeat(64);symlinkSync('/dev/null',join(dir,key+'.json'));expect(()=>ledger.get(key,customer,requester)).toThrow();expect(ledger.get('../other',customer,requester)).toBeNull();});
});
