/** Owner-controlled read-only commercial journal validation and portfolio view. */
import {join} from 'node:path';
import {privateDirectory,privateRead,withDeploymentLock} from './customer-commissioning-inputs';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {commercialCustomerView} from '../src/lib/vendor-commercial-journal';
async function main(){
 const [root,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length)throw new Error('Private owner invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);
  const registry=parseVendorRegistry(JSON.parse(privateRead(join(root,'registry.json'),262144).toString()));
  const journal=JSON.parse(privateRead(join(root,'commercial-journal.json'),16*1024*1024).toString());
  const view=commercialCustomerView(journal,new Set(registry.map(c=>c.id)),'all');
  console.log(JSON.stringify({status:'commercial_journal_validated',...view},null,2));
 });
}
main().catch(()=>{console.error('Commercial journal refused. Review owner-controlled records.');process.exitCode=1;});
