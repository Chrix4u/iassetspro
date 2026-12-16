/** Independent broker process. Requires pre-existing reviewed configuration and
 * owner enrollment; does not generate or modify any credentials on startup. */
import {createPrivateKey,createPublicKey} from 'node:crypto';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {lstatSync,realpathSync} from 'node:fs';
import {createOwnerBrokerHandler,ownerBrokerHost} from '../src/lib/vendor-owner-broker-http';
import {parseConsoleOperators} from '../src/lib/vendor-console-operators';
import {createOwnerPasswordStore} from '../src/lib/vendor-owner-password-store';
import {createOwnerMfaStore,readPrivateMfaFile} from '../src/lib/vendor-owner-mfa-store';
import {parseOwnerAuthorizationPolicy} from '../src/lib/vendor-owner-authorization';
import {brokerCredentialRevision} from '../src/lib/vendor-owner-broker';
import {createOwnerChallengeStore} from '../src/lib/vendor-owner-challenges';
import {parseVendorRegistry} from '../src/lib/vendor-customer-registry';
import {parseInspectionEndpoints} from '../src/lib/vendor-inspection-target';
import {brokerReviewRoot,brokerOutboxRoot,readBrokerFile,loadBrokerReview,deliverOwnerAuthorization} from '../src/lib/vendor-owner-broker-files';
const config='/etc/iassetspro-owner-broker',state='/var/lib/iassetspro-owner-broker';
function main(){
 const [mode,...extra]=process.argv.slice(2),uid=process.getuid?.(),gid=process.getgid?.();
 if(!uid||!gid||extra.length||mode!==undefined&&mode!=='--check')throw new Error('Dedicated broker service identity required');
 const file=(n:string,max:number)=>readBrokerFile(config,n,0,0o750,0o640,max,gid);
 const json=(n:string,max:number)=>JSON.parse(file(n,max).toString('utf8')) as unknown;
 const policy=()=>parseOwnerAuthorizationPolicy(json('policy.json',262144));
 const passwords=createOwnerPasswordStore(join(state,'passwords'),uid,()=>parseConsoleOperators(json('operators.json',262144)),8);
 const operator=()=>{const operators=passwords.operators(),p=policy();if(operators.length!==1||operators[0].id!==p.ownerId||brokerCredentialRevision(operators[0])!==p.credentialRevision)throw new Error('Commissioned broker owner mismatch');return operators[0];};
 const owner=operator();
 const mfa=createOwnerMfaStore(join(state,'mfa'),uid,readPrivateMfaFile(join(state,'mfa-master.key'),uid,32));
 if(mfa.status(owner.id,owner.mfaGeneration!).status!=='active')throw new Error('Independent owner enrollment required');
 const signingKey=createPrivateKey({key:readPrivateMfaFile(join(state,'broker-signing.key'),uid,4096),format:'der',type:'pkcs8'});
 const p=policy();
 if(signingKey.asymmetricKeyType!=='ed25519'||!p.key.equals(createPublicKey(signingKey)))throw new Error('Independent broker key mismatch');
 const proxy=json('https-proxy.json',4096) as {host?:unknown;token?:unknown};
 if(!proxy||Object.keys(proxy).length!==2||proxy.host!==ownerBrokerHost||typeof proxy.token!=='string'||!/^[a-f0-9]{64}$/.test(proxy.token))throw new Error('Reviewed broker proxy required');
 const challenges=createOwnerChallengeStore(join(state,'challenges'),uid);
 const out=lstatSync(brokerOutboxRoot),reviews=lstatSync(brokerReviewRoot);
 if(realpathSync(brokerOutboxRoot)!==brokerOutboxRoot||!out.isDirectory()||out.uid!==uid||(out.mode&0o7777)!==0o700||realpathSync(brokerReviewRoot)!==brokerReviewRoot||!reviews.isDirectory()||reviews.uid!==0||reviews.gid!==gid||(reviews.mode&0o7777)!==0o750)throw new Error('Protected review and delivery directories required');
 const registry=()=>{const customers=parseVendorRegistry(json('registry.json',262144));return {customers,endpoints:parseInspectionEndpoints(json('inspection-endpoints.json',262144),customers)};};
 const load=(customerId:string,requestId:string)=>{
  const {customers,endpoints}=registry(),customer=customers.find(c=>c.id===customerId),target=endpoints.get(customerId);
  if(!customer||!target)throw new Error('Registered broker customer required');
  const data=loadBrokerReview(brokerReviewRoot,gid,requestId);if(data.receipt.draft.customerId!==customerId)throw new Error('Broker review target mismatch');
  return {customer,target,...data};
 };
 registry();
 const handler=createOwnerBrokerHandler({proxyToken:proxy.token,operator,policy,mfa,challenges,signingKey,load,deliver:(data,id)=>{deliverOwnerAuthorization(brokerOutboxRoot,uid,id,data);},audit:e=>console.log(JSON.stringify({type:'vendor_owner_broker',at:new Date().toISOString(),...e}))});
 if(mode==='--check'){console.log('Independent broker configuration verified; listener disabled.');return;}
 const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},handler);server.maxConnections=12;server.keepAliveTimeout=2000;server.listen(8790,'127.0.0.1');server.on('error',()=>{console.error('Independent broker listener refused');process.exitCode=1;});
}
try{main();}catch{console.error('Independent owner broker refused: reviewed configuration, credential enrollment and custody required.');process.exitCode=1;}
