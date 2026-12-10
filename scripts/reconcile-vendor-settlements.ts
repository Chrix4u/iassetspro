/** Root-only, read-only comparison of an explicitly selected journal and normalized external statement. */
import {join} from 'node:path';
import {privateDirectory,privateRead,withDeploymentLock} from './customer-commissioning-inputs';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {reconcileCommercialSettlements} from '../src/lib/vendor-settlement-reconciliation';
async function main(){
 const [root,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length)throw new Error('Private owner invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);
  const read=(name:string,max:number)=>privateRead(join(root,name),max);
  const customers=new Set(parseVendorRegistry(JSON.parse(read('registry.json',262144).toString())).map(c=>c.id));
  const report=reconcileCommercialSettlements(read('commercial-journal.json',16*1024*1024),read('settlement-statement.json',16*1024*1024),JSON.parse(read('settlement-reconciliation-policy.json',2*1024*1024).toString()),customers);
  console.log(JSON.stringify(report,null,2));
  if(report.status!=='consistent_with_supplied_statement')process.exitCode=2;
 });
}
main().catch(()=>{console.error('Settlement comparison refused. Inspect the private reviewed inputs; no records changed.');process.exitCode=1;});
