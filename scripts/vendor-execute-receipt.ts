/** Root-controlled one-shot receipt execution; no web route or background auto-apply. */
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../src/lib/create-postgres-adapter';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {parseInspectionEndpoints} from '../src/lib/vendor-inspection-target';
import {parseApprovalAuthorities} from '../src/lib/vendor-license-approval';
import {parseRequestReceipt} from '../src/lib/vendor-request-ledger';
import {executeReviewedReceipt,reviewedReceiptDependencies} from '../src/lib/vendor-receipt-execution';
async function main(){
 const [root,id,requestId,mode,fingerprint,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||!id||!/^[-a-zA-Z0-9_]{1,63}$/.test(id)||!requestId||!/^[a-f0-9]{64}$/.test(requestId)||extra.length||!(mode==='--check'&&!fingerprint||mode==='--apply'&&/^[a-f0-9]{64}$/.test(fingerprint??'')))throw new Error('Private operator invocation required');
 const s=lstatSync(root);if(!s.isDirectory()||s.uid!==0||(s.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private directory required');
 const read=(name:string,max:number)=>{const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const f=fstatSync(fd);if(!f.isFile()||f.uid!==0||(f.mode&0o077)!==0||f.size>max)throw new Error('Private regular file required');return JSON.parse(readFileSync(fd,'utf8')) as unknown;}finally{closeSync(fd);}};
 const customers=parseVendorRegistry(read('registry.json',262144));
 const customer=customers.find(c=>c.id===id),endpoint=parseInspectionEndpoints(read('inspection-endpoints.json',262144),customers).get(id);
 if(!customer||!endpoint)throw new Error('Registered target required');
 const receipt=parseRequestReceipt(read(requestId+'.receipt.json',65536));if(receipt.id!==requestId)throw new Error('Receipt identity mismatch');
 const authorities=parseApprovalAuthorities(read('approval-authorities.json',262144)),envelope=read(requestId+'.approval.json',131072);
 const url=process.env.DATABASE_URL;if(!url)throw new Error('Explicit reviewed connection required');const u=new URL(url);
 if(!['postgres:','postgresql:'].includes(u.protocol)||u.hostname!==endpoint.host||Number(u.port||5432)!==endpoint.port||decodeURIComponent(u.pathname.slice(1))!==endpoint.database||!u.username||!u.password||u.hash||[...u.searchParams.keys()].some(k=>!['schema','sslmode','sslrootcert'].includes(k)||u.searchParams.getAll(k).length!==1)||u.searchParams.has('schema')&&u.searchParams.get('schema')!=='public')throw new Error('Registered database endpoint required');
 if(endpoint.host!=='127.0.0.1'&&endpoint.host!=='localhost'&&u.searchParams.get('sslmode')!=='verify-full')throw new Error('Remote execution requires verified TLS');
 const db=new PrismaClient({adapter:createAdapter(url)});
 try{const result=await executeReviewedReceipt({receipt,envelope,authorities,customer,target:endpoint,mode:mode as '--check'|'--apply',approvedFingerprint:fingerprint},reviewedReceiptDependencies(db,customer));console.log(JSON.stringify(result,null,2));}finally{await db.$disconnect();}
}
main().catch(()=>{console.error('Reviewed receipt refused or outcome unconfirmed; reconcile with private operator evidence. Do not retry automatically.');process.exitCode=1;});
