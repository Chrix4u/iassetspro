import {createPublicKey} from 'node:crypto';
import {createOwnerGatewayProofVerifier} from '../src/lib/vendor-owner-gateway-proof';
import {createOwnerProfileStore} from '../src/lib/vendor-owner-profile';
import {createCommercialRequestRegister} from '../src/lib/vendor-commercial-requests';
import {createOwnerReviewReader} from '../src/lib/vendor-owner-review-store';
import {createExecutionQueue} from '../src/lib/vendor-execution-queue';
/** Separate, non-root, loopback-only operator service. Never reverse proxy publicly. */
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { isAbsolute, join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {createApprovalHandoffStore} from '../src/lib/vendor-approval-handoff';
import {parseApprovalAuthorities} from '../src/lib/vendor-license-approval';
import {createOwnerPasswordStore} from '../src/lib/vendor-owner-password-store';
import {createOwnerMfaStore,readPrivateMfaFile} from '../src/lib/vendor-owner-mfa-store';
import { createRequestLedger } from '../src/lib/vendor-request-ledger';
import { createVendorConsoleHandler } from '../src/lib/vendor-console';
import {parseContractReferences} from '../src/lib/vendor-contract-references';
import { parseConsoleOperators } from '../src/lib/vendor-console-operators';
import { parseVendorRegistry } from '../src/lib/vendor-customer-registry';
import {parseInspectionEndpoints,verifyInspectionConnection,type InspectionEndpoint} from '../src/lib/vendor-inspection-target';
import { inspectRequestStatuses } from '../src/lib/vendor-request-status';
import { inspectCustomerRenewals,inspectRenewalNotificationCount } from '../src/lib/vendor-customer-renewals';
import { inspectVendorCustomer } from '../src/lib/vendor-customer-inspection';

async function main(){
 const [root,rawPort,mode,...extra]=process.argv.slice(2);const uid=process.getuid?.();const port=Number(rawPort??'8789');
 if(uid===undefined||uid===0||!root||!isAbsolute(root)||extra.length||mode!==undefined&&mode!=='--check'||!Number.isInteger(port)||port<1024||port>65535)throw new Error('Dedicated non-root operator account required');
 const checkRoot=()=>{const stat=lstatSync(root);if(!stat.isDirectory()||stat.uid!==uid||(stat.mode&0o077)!==0||realpathSync(root)!==root)throw new Error('Private canonical operator directory required');};
 const file=(name:string,max:number)=>{checkRoot();const fd=openSync(join(root,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);try{const stat=fstatSync(fd);if(!stat.isFile()||stat.uid!==uid||(stat.mode&0o077)!==0||stat.size>max)throw new Error('Private operator file required');return readFileSync(fd,'utf8');}finally{closeSync(fd);}};
 const delegated=port===18789;
 const view=delegated?JSON.parse(readFileSync(join(process.env.CREDENTIALS_DIRECTORY??'/does-not-exist','view.json'),'utf8')):null;
 const gatewayIdentity=delegated?createOwnerGatewayProofVerifier(createPublicKey(view.gatewayPublicKey)):undefined;
 const list=()=>parseVendorRegistry(JSON.parse(file('registry.json',262144)));
 const contracts=()=>{try{return parseContractReferences(JSON.parse(file('contracts.json',1024*1024)),list());}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}};
 const baseOperators=()=>parseConsoleOperators(delegated?view.scope:JSON.parse(file('operators.json',262144)));
 const endpoints=()=>parseInspectionEndpoints(JSON.parse(file('inspection-endpoints.json',262144)),list());
 const proxyPath=join(root,'https-proxy.json');let httpsProxy:{host:string;token:string}|undefined;
 if(delegated){httpsProxy={host:'iassetsproadmin.lightworldtech.com',token:view.proxyToken};}else try{lstatSync(proxyPath);const raw=JSON.parse(file('https-proxy.json',4096));if(!raw||Object.keys(raw).length!==2||raw.host!=='iassetsproadmin.lightworldtech.com'||typeof raw.token!=='string'||! /^[a-f0-9]{64}$/.test(raw.token))throw new Error('Invalid HTTPS proxy configuration');httpsProxy=raw;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
 let passwords:ReturnType<typeof createOwnerPasswordStore>|undefined;
 if(!delegated)try{lstatSync(join(root,'passwords'));if(!httpsProxy)throw new Error('Password management requires HTTPS');passwords=createOwnerPasswordStore(join(root,'passwords'),uid,baseOperators);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 const operators=()=>{if(passwords)return passwords.operators();const configured=baseOperators();if(configured.some(o=>o.passwordManagement))throw new Error('Password store required');return configured;};
 const configured=list(),configuredOperators=operators();contracts();const initial=endpoints();for(const customer of configured)verifyInspectionConnection(file(customer.id+'.dsn',8192).trim(),initial.get(customer.id)!);const ledger=createRequestLedger(join(root,'requests'),uid);const host='127.0.0.1:'+port;
 let approvalHandoff:Parameters<typeof createVendorConsoleHandler>[0]['approvalHandoff'];
 let inboxExists=false;try{lstatSync(join(root,'approval-inbox'));inboxExists=true;if(!httpsProxy)throw new Error('Approval handoff requires HTTPS');const authorities=()=>parseApprovalAuthorities(JSON.parse(file('approval-authorities.json',262144)));authorities();approvalHandoff={store:createApprovalHandoffStore(join(root,'approval-inbox'),uid),authorities,target:customer=>{const t=endpoints().get(customer.id);if(!t||t.database!==customer.database)throw new Error('Approval endpoint mismatch');return t;}};}catch(e){if(inboxExists||(e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 let executionQueue:ReturnType<typeof createExecutionQueue>|undefined;
 let queueExists=false;try{lstatSync(join(root,'execution-queue'));queueExists=true;if(!approvalHandoff||!httpsProxy)throw new Error('Execution queue requires reviewed signed handoff');executionQueue=createExecutionQueue(join(root,'execution-queue'),uid);}catch(e){if(queueExists||(e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 let ownerReview:Parameters<typeof createVendorConsoleHandler>[0]['ownerReview'];
 if(!delegated)try{lstatSync('/var/lib/iassetspro-vendor-review');if(!httpsProxy)throw new Error('Protected previews require HTTPS');const read=createOwnerReviewReader('/var/lib/iassetspro-vendor-review');ownerReview=(customer,receipt)=>{const endpoint=endpoints().get(customer.id);if(!endpoint)throw new Error('Missing preview endpoint');return read(receipt,customer,endpoint);};}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 let commercialRequests:ReturnType<typeof createCommercialRequestRegister>|undefined;try{lstatSync(join(root,'commercial-requests'));if(!httpsProxy)throw new Error('Private commercial requests require HTTPS');commercialRequests=createCommercialRequestRegister(join(root,'commercial-requests'),uid);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 let ownerBrokerEnabled=false;if(!delegated)try{lstatSync(join(root,'owner-broker-link.json'));const b=JSON.parse(file('owner-broker-link.json',4096));if(!httpsProxy||!ownerReview||!b||Object.keys(b).length!==2||b.version!==1||b.enabled!==true)throw new Error('Reviewed broker link configuration required');ownerBrokerEnabled=true;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 let profiles:ReturnType<typeof createOwnerProfileStore>|undefined;if(!delegated)try{lstatSync(join(root,'profiles'));if(!httpsProxy)throw new Error('Owner profiles require HTTPS');profiles=createOwnerProfileStore(join(root,'profiles'),uid);for(const o of configuredOperators)profiles.read(o.id);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 if(delegated&&configuredOperators.some(o=>o.mfaGeneration||o.passwordManagement||o.passwordVerifier))throw Error('Only credential-free view scope allowed');
 const requiredMfa=configuredOperators.filter(o=>o.mfaGeneration);
 if(requiredMfa.length&&!httpsProxy)throw new Error('Enrolled owner requires HTTPS console');
 const mfa=requiredMfa.length?createOwnerMfaStore(join(root,'mfa'),uid,readPrivateMfaFile(join(root,'mfa-master.key'),uid,32)):undefined;
 for(const o of requiredMfa)mfa!.status(o.id,o.mfaGeneration!);
 const withCustomer=async<T>(customer:ReturnType<typeof list>[number],fn:(db:PrismaClient,endpoint:InspectionEndpoint)=>Promise<T>)=>{
   const endpoint=endpoints().get(customer.id);if(!endpoint||endpoint.database!==customer.database)throw new Error('Target mismatch');
   const url=verifyInspectionConnection(file(customer.id+'.dsn',8192).trim(),endpoint);
   const db=new PrismaClient({adapter:new PrismaPg({connectionString:url,connectionTimeoutMillis:5000,max:1})});try{return await fn(db,endpoint);}finally{await db.$disconnect();}
 };
 if(mode==='--check'){if(!configured.length)throw new Error('No installation configured');for(const customer of configured)await withCustomer(customer,(db,endpoint)=>inspectVendorCustomer(db,customer,endpoint));console.log(JSON.stringify({checked:configured.length,status:'configuration-verified',listener:false}));return;}
 const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},createVendorConsoleHandler({host,httpsProxy,gatewayIdentity,operators,mfa,passwords,profiles,list,ledger,contracts,approvalHandoff,executionQueue,ownerReview,ownerBrokerEnabled,commercialRequests,commercialJournal:()=>JSON.parse(file('commercial-journal.json',16*1024*1024)),audit:event=>console.log(JSON.stringify({type:'vendor_console_access',at:new Date().toISOString(),...event})),inspect:customer=>withCustomer(customer,(db,endpoint)=>inspectVendorCustomer(db,customer,endpoint)),renewals:customer=>withCustomer(customer,(db,endpoint)=>inspectCustomerRenewals(db,customer,endpoint)),renewalCount:customer=>withCustomer(customer,(db,endpoint)=>inspectRenewalNotificationCount(db,customer,endpoint)),statuses:(customer,receipts)=>withCustomer(customer,(db,endpoint)=>inspectRequestStatuses(db,customer,receipts,endpoint))}));server.maxConnections=20;server.keepAliveTimeout=2000;server.listen(port,'127.0.0.1',()=>console.log('Private read-only vendor console listening on '+host));
 server.on('error',()=>{console.error('Private vendor console could not bind');process.exitCode=1;});
}
main().catch(()=>{console.error('Vendor console refused: verify dedicated operator account, private registry, connection permissions and port.');process.exitCode=1;});
