/** Read-only direct-origin TLS monitor; no private keys, HTTP, DNS or certificate mutations. */
import {inspectOriginCertificates} from '../src/lib/vendor-origin-certificate-health';
async function main(){
 const args=process.argv.slice(2);
 if(args.length!==2||args[0]!=='--origin-ip')throw new Error('Explicit reviewed origin address required');
 const report=await inspectOriginCertificates(args[1]);
 console.log(JSON.stringify(report));
 if(report.status!=='healthy')process.exitCode=2;
}
main().catch(()=>{console.error('Origin certificate monitor unavailable');process.exitCode=1;});
