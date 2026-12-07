/** Offline root operator: assemble a receipt-bound unsigned approval payload. */
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {parseInspectionEndpoints} from '../src/lib/vendor-inspection-target';
import {prepareReviewedHandoff} from '../src/lib/vendor-reviewed-handoff';
function main(){
 const [root,id,requestId,minutes='60',...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||!isAbsolute(root)||!id||!/^[-a-zA-Z0-9_]{1,63}$/.test(id)||!requestId||!/^[a-f0-9]{64}$/.test(requestId)||!/^\d{1,4}$/.test(minutes)||extra.length)throw new Error('Private root operator invocation required');
 const stat=lstatSync(root);if(!stat.isDirectory()||stat.uid!==0||(stat.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private canonical directory required');
 const read=(name:string,max:number)=>{const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==0||(s.mode&0o077)!==0||s.size>max)throw new Error('Private regular file required');return JSON.parse(readFileSync(fd,'utf8')) as unknown;}finally{closeSync(fd);}};
 const customers=parseVendorRegistry(read('registry.json',262144));const customer=customers.find(c=>c.id===id);if(!customer)throw new Error('Unknown customer');
 const endpoint=parseInspectionEndpoints(read('inspection-endpoints.json',262144),customers).get(id);if(!endpoint)throw new Error('Unknown endpoint');
 const prepared=prepareReviewedHandoff(read(requestId+'.receipt.json',65536),read(requestId+'.preview.json',1048576),customer,endpoint,new Date(),Number(minutes));
 if(prepared.payload.requestId!==requestId)throw new Error('Receipt filename mismatch');
 console.log(JSON.stringify(prepared,null,2));
}
try{main();}catch{console.error('Unsigned handoff refused: verify private receipt, exact preview digest, registry and endpoint.');process.exitCode=1;}
