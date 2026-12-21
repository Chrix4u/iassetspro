import {createPortalGateway} from '../src/lib/vendor-portal-gateway';
import {createVendorConsoleHandler} from '../src/lib/vendor-console';
import {createRequestLedger,type RequestReceipt} from '../src/lib/vendor-request-ledger';
import {createOwnerProfileStore} from '../src/lib/vendor-owner-profile';
import {verifyInspectionConnection} from '../src/lib/vendor-inspection-target';
import {inspectVendorCustomer} from '../src/lib/vendor-customer-inspection';
import {inspectRequestStatuses} from '../src/lib/vendor-request-status';
import {readBrokerFile} from '../src/lib/vendor-owner-broker-files';
import {createPrivateKey,createPublicKey,randomBytes} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {createOwnerMfaStore,readPrivateMfaFile} from '../src/lib/vendor-owner-mfa-store';
import {createIntegratedOwnerAuthority,portalOutboxRoot} from '../src/lib/vendor-integrated-owner';
import type {PortalCommand,PortalResult} from '../src/lib/vendor-portal-client';
import {deliverOwnerAuthorization,ownerDeliveries} from '../src/lib/vendor-owner-broker-files';
import {createPortalRetryStore,portalRetryRoot,hasUnresolvedPortalDelivery} from '../src/lib/vendor-portal-retry';
import {parseVendorManifest} from '../src/lib/vendor-entitlement-plan';
import {executeVendorOperation} from '../src/lib/vendor-entitlement-service';
import {verifyPreviewConnection} from '../src/lib/vendor-owner-preview-publication';
import {consoleRoot,portalConfiguration} from '../src/lib/vendor-portal-config';

async function main(){
 const uid=process.getuid?.()??0,creds=process.env.CREDENTIALS_DIRECTORY;
 const check=process.argv[2]==='--check';
 if(!uid||!creds||process.argv.length!==(check?3:2))throw Error('Private service required');
 const cfg=portalConfiguration(uid),{customer,target}=cfg;
 const key=createPrivateKey(readFileSync(creds+'/issuer.key'));
 const mfa=createOwnerMfaStore(consoleRoot+'/mfa',uid,readPrivateMfaFile(consoleRoot+'/mfa-master.key',uid,32));
 const connectionString=verifyPreviewConnection(process.env.DATABASE_URL??'',target,'iassetspro_gtp_license_preview');
 const db=new PrismaClient({adapter:new PrismaPg({connectionString,connectionTimeoutMillis:4000,max:2})});
 const retry=createPortalRetryStore(portalRetryRoot);
 const deliveriesFor=(r:RequestReceipt)=>ownerDeliveries(portalOutboxRoot,uid,customer.id).filter(job=>job.receipt.id===r.id);
 const authority=createIntegratedOwnerAuthority({
  key,mfa,policy:()=>cfg.current().policy,target:()=>target,
  preview:async(_,r)=>executeVendorOperation(db,parseVendorManifest(r.draft.manifest),'--preview'),
  pending:(_,r)=>{
   const jobs=deliveriesFor(r);
   const names=readdirSync(portalOutboxRoot).filter(n=>n.startsWith(r.id+'-')&&n.endsWith('.json'));
   return names.length!==jobs.length||hasUnresolvedPortalDelivery(jobs,retry.allows);
  },
  deliver:(receipt,review,envelope)=>{deliverOwnerAuthorization(portalOutboxRoot,uid,receipt.id,{receipt,review,envelope});}
 });
 async function handle(cmd:PortalCommand,receipt:RequestReceipt):Promise<PortalResult>{
  const {operator}=cfg.current();
  const keys=cmd?.action==='begin'?'action,customerId,ownerId,requestId,sessionBinding':'action,challengeId,confirmed,customerId,factor,ownerId,requestId,reviewFingerprint,sessionBinding';
  if(!cmd||Object.keys(cmd).sort().join(',')!==keys||cmd.customerId!==customer.id||cmd.ownerId!==operator.id||typeof cmd.requestId!=='string')throw Error('Invalid context');
  if(receipt.id!==cmd.requestId)throw Error('Incorrect receipt');
  const ctx={customer,operator,receipt,sessionBinding:cmd.sessionBinding};
  if(cmd.action==='begin'){
   if(authority.pending(ctx)){
    const outstanding=deliveriesFor(receipt).some(job=>Date.parse(job.payload.issuedAt)<=Date.now()&&Date.parse(job.payload.expiresAt)>Date.now());
    return {state:outstanding?'pending':'blocked'};
   }
   const item=await authority.begin(ctx);
   return {state:'review',item,retry:deliveriesFor(receipt).length>0};
  }
  if(cmd.action!=='confirm'||cmd.confirmed!==true||typeof cmd.factor!=='string'||typeof cmd.challengeId!=='string'||typeof cmd.reviewFingerprint!=='string')throw Error('Invalid confirmation');
  authority.confirm(ctx,cmd);return {state:'pending'};
 }
 const file=(name:string)=>readBrokerFile(consoleRoot,name,uid,0o700,0o600,8192).toString('utf8');
 const httpsProxy=JSON.parse(file('https-proxy.json'));
 const view=JSON.parse(readFileSync(creds+'/view.json','utf8'));
 const gatewayKey=createPrivateKey(readFileSync(creds+'/gateway.key'));
 if(!createPublicKey(gatewayKey).equals(createPublicKey(view.gatewayPublicKey))||!createPublicKey(key).equals(cfg.current().policy.key)||createPublicKey(key).equals(createPublicKey(gatewayKey))||httpsProxy.token===view.proxyToken)throw Error('Independent gateway keys required');
 const current=()=>{
  const {policy,operator}=cfg.current();
  const scope=view.scope?.operators?.[0];
  const fields=['id','customers','requesterActors','reviewCustomers','commercialCustomers','commercialRequestCustomers','commercialCatalog'] as const;
  if(!scope||view.scope.operators.length!==1||fields.some(k=>JSON.stringify(scope[k])!==JSON.stringify(operator[k])))throw Error('Delegated scope mismatch');
  return policy;
 };
 const gateway=createPortalGateway(gatewayKey,current,{port:18789,proxyToken:view.proxyToken});
 const operator=cfg.current().operator;
 if(mfa.status(operator.id,operator.mfaGeneration!).status!=='active')throw Error('Active owner required');
 const readDb=new PrismaClient({adapter:new PrismaPg({connectionString:verifyInspectionConnection(file('gtp.dsn').trim(),target),connectionTimeoutMillis:4000,max:1})});
 const handler=createVendorConsoleHandler({host:'127.0.0.1:8789',httpsProxy,gateway,
  operators:()=>[cfg.current().operator],mfa,passwords:cfg.passwords,
  profiles:createOwnerProfileStore(consoleRoot+'/profiles',uid),list:()=>[customer],
  ledger:createRequestLedger(consoleRoot+'/empty-ledger',uid),portal:{customerId:customer.id,send:handle},
  audit:e=>console.log(JSON.stringify({type:'super_admin_gateway',...e})),
  inspect:()=>inspectVendorCustomer(readDb,customer,target),
  statuses:(_,receipts)=>inspectRequestStatuses(readDb,customer,receipts,target)
 });
 if(check){
  const id=process.env.PORTAL_CHECK_RECEIPT;
  if(!id)throw Error('Read-only receipt required');
  const binding=randomBytes(32).toString('hex');
  const receipt=await gateway.receipt(id,customer,operator,binding);
  if(!receipt)throw Error('Missing receipt');
  const statuses=await inspectRequestStatuses(readDb,customer,[receipt],target);
  const item=await authority.begin({operator,customer,receipt,sessionBinding:binding});
  console.log(JSON.stringify({status:'preview-verified',audit:statuses.get(id),modules:item.review.modules.map(m=>m.code)}));
  await db.$disconnect();await readDb.$disconnect();return;
 }
 const server=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000},handler);
 server.maxConnections=20;server.keepAliveTimeout=2000;
 server.listen(8789,'127.0.0.1');
}
main().catch(()=>{console.error('Portal authority configuration refused');process.exitCode=1;});
