import {createPrivateKey} from 'node:crypto';
import {lstatSync,readFileSync,unlinkSync,readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {createOwnerMfaStore,readPrivateMfaFile} from '../src/lib/vendor-owner-mfa-store';
import {createIntegratedOwnerAuthority,portalOutboxRoot} from '../src/lib/vendor-integrated-owner';
import {portalSocket,type PortalCommand,type PortalResult} from '../src/lib/vendor-portal-client';
import {deliverOwnerAuthorization,pendingOwnerDeliveries} from '../src/lib/vendor-owner-broker-files';
import {parseVendorManifest} from '../src/lib/vendor-entitlement-plan';
import {executeVendorOperation} from '../src/lib/vendor-entitlement-service';
import {verifyPreviewConnection} from '../src/lib/vendor-owner-preview-publication';
import {consoleRoot,portalConfiguration} from '../src/lib/vendor-portal-config';

async function main(){
 const uid=process.getuid?.()??0,creds=process.env.CREDENTIALS_DIRECTORY;
 if(!uid||!creds||process.argv.length!==2)throw Error('Private service required');
 const cfg=portalConfiguration(uid),{customer,target}=cfg;
 const key=createPrivateKey(readFileSync(creds+'/issuer.key'));
 const mfa=createOwnerMfaStore(consoleRoot+'/mfa',uid,readPrivateMfaFile(consoleRoot+'/mfa-master.key',uid,32));
 const connectionString=verifyPreviewConnection(process.env.DATABASE_URL??'',target,'iassetspro_gtp_license_preview');
 const db=new PrismaClient({adapter:new PrismaPg({connectionString,connectionTimeoutMillis:4000,max:2})});
 const authority=createIntegratedOwnerAuthority({
  key,mfa,policy:()=>cfg.current().policy,target:()=>target,
  preview:async(_,r)=>executeVendorOperation(db,parseVendorManifest(r.draft.manifest),'--preview'),
  pending:(_,r)=>readdirSync(portalOutboxRoot).some(n=>n.startsWith(r.id+'-')&&n.endsWith('.json')),
  deliver:(receipt,review,envelope)=>{deliverOwnerAuthorization(portalOutboxRoot,uid,receipt.id,{receipt,review,envelope});}
 });
 async function handle(cmd:PortalCommand):Promise<PortalResult>{
  const {operator}=cfg.current();
  const keys=cmd?.action==='begin'?'action,customerId,ownerId,requestId,sessionBinding':'action,challengeId,confirmed,customerId,factor,ownerId,requestId,reviewFingerprint,sessionBinding';
  if(!cmd||Object.keys(cmd).sort().join(',')!==keys||cmd.customerId!==customer.id||cmd.ownerId!==operator.id||typeof cmd.requestId!=='string')throw Error('Invalid context');
  const receipt=cfg.receipt(cmd.requestId);
  const ctx={customer,operator,receipt,sessionBinding:cmd.sessionBinding};
  if(cmd.action==='begin'){
   if(authority.pending(ctx)){
    const outstanding=pendingOwnerDeliveries(portalOutboxRoot,uid,customer.id).find(job=>job.receipt.id===receipt.id);
    return {state:outstanding&&Date.now()-Date.parse(outstanding.payload.issuedAt)<60000?'pending':'blocked'};
   }
   const item=await authority.begin(ctx);
   if(JSON.stringify(cfg.receipt(receipt.id))!==JSON.stringify(receipt))throw Error('Request changed');
   return {state:'review',item};
  }
  if(cmd.action!=='confirm'||cmd.confirmed!==true||typeof cmd.factor!=='string'||typeof cmd.challengeId!=='string'||typeof cmd.reviewFingerprint!=='string')throw Error('Invalid confirmation');
  authority.confirm(ctx,cmd);return {state:'pending'};
 }
 const server=createServer({maxHeaderSize:2048,requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
  try{
   if(req.url!=='/'||req.method!=='POST'||req.headers['content-type']!=='application/json')throw Error('Invalid method');
   let body='';req.setEncoding('utf8');for await(const chunk of req){body+=chunk;if(body.length>2048)throw Error('Oversize');}
   res.end(JSON.stringify(await handle(JSON.parse(body))));
  }catch{res.statusCode=403;res.end('{}');}
 });
 server.maxConnections=8;server.keepAliveTimeout=1000;
 try{const f=lstatSync(portalSocket);if(!f.isSocket()||f.uid!==uid)throw Error('Untrusted socket');unlinkSync(portalSocket);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
 server.listen(portalSocket);
}
main().catch(()=>{console.error('Portal issuer configuration refused');process.exitCode=1;});
