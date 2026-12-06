/** Separate privileged operator entry point. No web route or browser write credentials. */
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../src/lib/create-postgres-adapter';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {parseApprovalAuthorities,parseApprovalPayload,verifyVendorLicenseApproval} from '../src/lib/vendor-license-approval';
import {executeVendorOperation} from '../src/lib/vendor-entitlement-service';
async function main(){
 const [root,id,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||!id||!/^[-a-zA-Z0-9_]{1,63}$/.test(id)||extra.length)throw new Error('Private root operator invocation required');
 const stat=lstatSync(root);if(!stat.isDirectory()||stat.uid!==0||(stat.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private canonical directory required');
 const read=(name:string,max:number)=>{const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||(s.mode&0o077)!==0||s.size>max)throw new Error('Private regular file required');return JSON.parse(readFileSync(fd,'utf8')) as unknown;}finally{closeSync(fd);}};
 const customer=parseVendorRegistry(read('registry.json',262144)).find(c=>c.id===id);if(!customer)throw new Error('Unknown customer');
 const authorities=parseApprovalAuthorities(read('approval-authorities.json',262144));
 const url=process.env.DATABASE_URL;if(!url||!/^postgres(?:ql)?:\/\//.test(url))throw new Error('Explicit approved database connection required');const target=new URL(url);
 if([...target.searchParams.keys()].some(key=>!['schema','sslmode','sslrootcert'].includes(key))||target.searchParams.getAll('schema').length>1||target.searchParams.has('schema')&&target.searchParams.get('schema')!=='public')throw new Error('Unsupported connection overrides');
 const envelope=read(id+'.approval.json',131072) as {payload?:unknown};
 const payload=parseApprovalPayload(envelope.payload);
 const receipt=payload.version===2?read(payload.requestId+'.receipt.json',65536):undefined;
 const approval=verifyVendorLicenseApproval(envelope,authorities,customer,{host:target.hostname,port:Number(target.port||5432),database:decodeURIComponent(target.pathname.slice(1))},new Date(),receipt);
 const db=new PrismaClient({adapter:createAdapter(url)});
 try{const result=await executeVendorOperation(db,approval.manifest,'--apply',approval.digest,{operators:approval.operators,approvalFingerprint:approval.approvalFingerprint,expiresAt:approval.expiresAt,...(approval.requestId?{requestId:approval.requestId}:{})});console.log(JSON.stringify({result,operators:approval.operators,approvalFingerprint:approval.approvalFingerprint,requestId:approval.requestId},null,2));}finally{await db.$disconnect();}
}
main().catch(()=>{console.error('Reviewed license operation refused: verify private authority registry, signatures, target, validity and current preview digest.');process.exitCode=1;});
