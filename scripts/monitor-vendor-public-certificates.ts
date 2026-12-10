/** Read-only public TLS monitor. No certificate issuance, private material, origin or DNS changes. */
import {inspectPublicCertificates} from '../src/lib/vendor-public-certificate-health';
async function main(){
 if(process.argv.slice(2).length)throw new Error('No arguments supported');
 const report=await inspectPublicCertificates();
 console.log(JSON.stringify(report));
 if(report.status!=='healthy')process.exitCode=2;
}
main().catch(()=>{console.error('Public certificate monitor unavailable');process.exitCode=1;});
