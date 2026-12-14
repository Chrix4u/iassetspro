import {brokerReviewRoot,publishBrokerReview} from '../src/lib/vendor-owner-broker-files';
/** Privileged operator publication, never a web route. Read-only exact preview. */
import {randomUUID} from 'node:crypto';
import {closeSync,constants,fchownSync,fchmodSync,fsyncSync,lstatSync,openSync,realpathSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {parseInspectionEndpoints} from '../src/lib/vendor-inspection-target';
import {readProtectedReceipt} from '../src/lib/vendor-protected-receipt';
import {parseVendorManifest} from '../src/lib/vendor-entitlement-plan';
import {executeVendorOperation} from '../src/lib/vendor-entitlement-service';
import {buildOwnerReviewArtifact,readOwnerReviewArtifact} from '../src/lib/vendor-owner-review';
import {verifyPreviewConnection} from '../src/lib/vendor-owner-preview-publication';
import {command,privateDirectory,privateRead,verifiedOperatorRelease,withDeploymentLock} from './customer-commissioning-inputs';
const output='/var/lib/iassetspro-vendor-review';
async function main(){
 const [root,id,requestId,brokerFlag,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!id||!/^[-a-zA-Z0-9_]{1,63}$/.test(id)||!requestId||!/^[a-f0-9]{64}$/.test(requestId)||extra.length||brokerFlag!==undefined&&brokerFlag!=='--broker')throw new Error('Explicit private preview publication invocation required');
 privateDirectory(root);
 const json=(name:string,max:number)=>JSON.parse(privateRead(join(root,name),max).toString('utf8')) as unknown;
 await withDeploymentLock(async()=>{
  const policy=json('owner-preview-policy.json',8192) as {version?:unknown;operatorRelease?:unknown;previewUser?:unknown};
  if(!policy||Object.keys(policy).length!==3||policy.version!==1||typeof policy.operatorRelease!=='string'||!/^[a-f0-9]{40}$/.test(policy.operatorRelease)||typeof policy.previewUser!=='string')throw new Error('Reviewed preview policy required');
  verifiedOperatorRelease(policy.operatorRelease);
  const customers=parseVendorRegistry(json('registry.json',262144)),customer=customers.find(c=>c.id===id);
  if(!customer)throw new Error('Registered customer required');
  const endpoint=parseInspectionEndpoints(json('inspection-endpoints.json',262144),customers).get(id);
  if(!endpoint)throw new Error('Registered endpoint required');
  const uid=Number(command('/usr/bin/id',['-u','iassetspro-vendor']));
  const receiptRoot='/var/lib/iassetspro-vendor-console/requests';
  const receipt=readProtectedReceipt(receiptRoot,uid,requestId);
  if(receipt.id!==requestId||receipt.draft.customerId!==id||receipt.draft.environment!==customer.environment||
   receipt.draft.manifest.database!==customer.database||receipt.draft.manifest.companyId!==customer.companyId||customer.profile!=='full')throw new Error('Exact saved receipt target required');
  const group=Number(command('/usr/bin/id',['-g','iassetspro-vendor']));
  const checkOutput=()=>{const s=lstatSync(output);if(realpathSync(output)!==output||!s.isDirectory()||s.uid!==0||s.gid!==group||(s.mode&0o7777)!==0o750||!Number.isSafeInteger(group)||group<=0)throw new Error('Root-controlled service-readable publication directory required');return s;};
  const initial=checkOutput();
  const url=verifyPreviewConnection(process.env.DATABASE_URL??'',endpoint,policy.previewUser);
  const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,max:1,connectionTimeoutMillis:5000})});
  const observed=new Date();let preview:unknown;
  try{
   // executeVendorOperation establishes a serializable READ ONLY transaction in preview mode.
   preview=JSON.parse(JSON.stringify(await executeVendorOperation(db,parseVendorManifest(receipt.draft.manifest),'--preview')));
  }finally{await db.$disconnect();}
  if(JSON.stringify(readProtectedReceipt(receiptRoot,uid,requestId))!==JSON.stringify(receipt))throw new Error('Receipt changed during review');
  const artifact=buildOwnerReviewArtifact(receipt,preview,customer,endpoint,observed);
  const review=readOwnerReviewArtifact(artifact,receipt,customer,endpoint);
  const data=JSON.stringify(artifact)+'\n';
  if(Buffer.byteLength(data)>262144)throw new Error('Preview publication exceeds capacity');
  const current=checkOutput();
  if(current.ino!==initial.ino||current.dev!==initial.dev)throw new Error('Publication directory changed');
  const file=join(output,requestId+'.json'),tmp=join(output,'.pending-'+randomUUID());
  try{
   const existing=lstatSync(file);
   if(!existing.isFile()||existing.uid!==0||existing.gid!==group||existing.nlink!==1||(existing.mode&0o7777)!==0o640)throw new Error('Unexpected previous preview');
  }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
  const fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{
   try{writeFileSync(fd,data);fchownSync(fd,0,group);fchmodSync(fd,0o640);fsyncSync(fd);}finally{closeSync(fd);}
   renameSync(tmp,file);
   const dir=openSync(output,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(dir);}finally{closeSync(dir);}
  }finally{try{unlinkSync(tmp);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}}
  if(brokerFlag==='--broker'){const brokerGid=Number(command('/usr/bin/id',['-g','iassetspro-owner-broker']));if(!Number.isSafeInteger(brokerGid)||brokerGid<=0)throw new Error('Independent broker identity required');publishBrokerReview(brokerReviewRoot,brokerGid,receipt,artifact);}
  console.log(JSON.stringify({status:'preview_published_not_authorized',requestId,customerId:id,planDigest:review.planDigest,expiresAt:review.expiresAt}));
 });
}
main().catch(()=>{console.error('Owner preview publication refused or unconfirmed. Review private inputs and publication evidence.');process.exitCode=1;});
