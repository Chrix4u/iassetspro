/** Private, read-only gateway lookup. No checkout, refund, ledger or licensing mutation. */
import {join} from 'node:path';
import {privateDirectory,privateRead,withDeploymentLock} from './customer-commissioning-inputs';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {verifyReviewedProviderPayment} from '../src/lib/vendor-provider-payment-verification';
async function main(){
 const [root,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length)throw new Error('Private owner invocation required');
 await withDeploymentLock(async()=>{
  privateDirectory(root);
  const read=(n:string,max:number)=>privateRead(join(root,n),max);
  const ids=new Set(parseVendorRegistry(JSON.parse(read('registry.json',262144).toString())).map(c=>c.id));
  const report=await verifyReviewedProviderPayment(read('commercial-journal.json',16*1024*1024),JSON.parse(read('gateway-verification-policy.json',8192).toString()),JSON.parse(read('gateway-verification-credentials.json',8192).toString()),ids);
  console.log(JSON.stringify(report));if(report.status!=='matches_provider_response')process.exitCode=2;
 });
}
main().catch(()=>{console.error('Reviewed gateway verification refused. Inspect private inputs. No changes applied.');process.exitCode=1;});
