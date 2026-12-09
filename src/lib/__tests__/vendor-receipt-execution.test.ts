import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {describe,it,expect,vi} from 'vitest';
import {executeReviewedReceipt} from '../vendor-receipt-execution';
import {approvalSigningBytes,parseApprovalAuthorities} from '../vendor-license-approval';
import type {VendorCustomer} from '../vendor-customer-registry';
const customer:VendorCustomer={id:'pilot',environment:'staging',database:'pilot_db',companyId:'company',hostname:'pilot.example.test',profile:'full'};
const target={host:'127.0.0.1',port:5432,database:'pilot_db'};
const manifest={database:customer.database,companyId:customer.companyId,actorId:'actor',reference:'fixture',changes:[{code:'assets',action:'revoke'}]};
const draft={draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:'requester',manifest};
const receipt={version:1,id:createHash('sha256').update('iassetspro-license-request-v1\n'+JSON.stringify(draft)).digest('hex'),createdAt:'2026-12-09T11:00:00.000Z',status:'unsigned',draft};
const pairs=[generateKeyPairSync('ed25519'),generateKeyPairSync('ed25519')];
const authorities=parseApprovalAuthorities({version:1,authorities:pairs.map((p,i)=>({id:i?'approver':'requester',role:i?'approver':'requester',publicKey:p.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{pilot:i?'other-actor':'actor'}}))});
const payload={version:2,requestId:receipt.id,customerId:customer.id,environment:customer.environment,hostname:customer.hostname,databaseHost:target.host,databasePort:target.port,manifest,planDigest:'a'.repeat(64),issuedAt:'2026-12-09T11:30:00.000Z',expiresAt:'2026-12-09T13:00:00.000Z'};
const bytes=approvalSigningBytes(payload),fingerprint=createHash('sha256').update(bytes).digest('hex');
const envelope={payload,signatures:pairs.map((p,i)=>({operatorId:i?'approver':'requester',signature:sign(null,bytes,p.privateKey).toString('base64')}))};
const input={receipt,envelope,authorities,customer,target,mode:'--apply' as const,approvedFingerprint:fingerprint};
const now=()=>new Date('2026-12-09T12:00:00.000Z');
function deps(){return {preview:vi.fn(async()=>({digest:payload.planDigest})),apply:vi.fn(async()=>({})),status:vi.fn<()=>Promise<string>>().mockResolvedValueOnce('not-confirmed').mockResolvedValue('completed')};}
describe('receipt execution worker',()=>{
 it('validates signatures and exact execution fingerprint before accessing the DB',async()=>{for(const x of [{...input,approvedFingerprint:'b'.repeat(64)},{...input,envelope:{...envelope,signatures:[envelope.signatures[0],envelope.signatures[0]]}},{...input,target:{...target,database:'other'}}]){const d=deps();await expect(executeReviewedReceipt(x,d,now)).rejects.toThrow();expect(d.status).not.toHaveBeenCalled();expect(d.apply).not.toHaveBeenCalled();}});
 it('check mode never writes and verifies the current preview',async()=>{const d=deps();await expect(executeReviewedReceipt({...input,mode:'--check',approvedFingerprint:undefined},d,now)).resolves.toMatchObject({status:'ready-for-authorized-operator'});expect(d.preview).toHaveBeenCalledOnce();expect(d.apply).not.toHaveBeenCalled();});
 it('refuses stale plan, ambiguous status, and a different prior completion',async()=>{const stale=deps();stale.preview.mockResolvedValue({digest:'0'.repeat(64)});await expect(executeReviewedReceipt(input,stale,now)).rejects.toThrow(/plan changed/);expect(stale.apply).not.toHaveBeenCalled();for(const status of ['review-required','unavailable','completed']){const d=deps();d.status.mockReset().mockResolvedValueOnce(status).mockResolvedValue('review-required');await expect(executeReviewedReceipt(input,d,now)).rejects.toThrow();expect(d.apply).not.toHaveBeenCalled();}});
 it('applies once and confirms the exact fingerprint, plan digest and signers',async()=>{const d=deps();await expect(executeReviewedReceipt(input,d,now)).resolves.toMatchObject({status:'completed',approvalFingerprint:fingerprint});expect(d.apply).toHaveBeenCalledOnce();expect(d.status).toHaveBeenLastCalledWith(expect.objectContaining({id:receipt.id}),{digest:payload.planDigest,approvalFingerprint:fingerprint,operators:['approver','requester']});});
 it('reconciles a committed but interrupted response without replaying the write',async()=>{const d=deps();d.apply.mockRejectedValue(new Error('lost response'));await expect(executeReviewedReceipt(input,d,now)).resolves.toMatchObject({status:'completed-after-reconciliation'});expect(d.apply).toHaveBeenCalledOnce();});
 it('never retries an unconfirmed or ambiguous write',async()=>{for(const fail of [false,true]){const d=deps();d.status.mockReset().mockResolvedValue('not-confirmed');if(fail)d.apply.mockRejectedValue(new Error('lost response'));await expect(executeReviewedReceipt(input,d,now)).rejects.toThrow(/reconcile manually/);expect(d.apply).toHaveBeenCalledOnce();}});
 it('reports already completed only when exact evidence matches, without mutation',async()=>{const d=deps();d.status.mockReset().mockResolvedValue('completed');await expect(executeReviewedReceipt(input,d,now)).resolves.toMatchObject({status:'already-completed'});expect(d.preview).not.toHaveBeenCalled();expect(d.apply).not.toHaveBeenCalled();});
 it('refuses approval expiry during preview',async()=>{const d=deps();let calls=0;await expect(executeReviewedReceipt(input,d,()=>++calls===1?now():new Date(payload.expiresAt))).rejects.toThrow(/expired/);expect(d.apply).not.toHaveBeenCalled();});
});
