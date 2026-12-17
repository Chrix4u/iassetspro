import {request,type IncomingMessage,type ServerResponse} from 'node:http';
import type {KeyObject} from 'node:crypto';
import {issueOwnerGatewayProof} from './vendor-owner-gateway-proof';
import {createOwnerGatewayConsoleForwarder} from './vendor-owner-gateway-forward';
import {parseRequestReceipt,canReadRequest} from './vendor-request-ledger';
import type {VendorCustomer} from './vendor-customer-registry';
import type {VendorConsoleOperator} from './vendor-console-operators';
import type {OwnerAuthorizationPolicy} from './vendor-owner-authorization';

// Security, profile, login and all privileged review/confirmation requests
// terminate here. The private console receives no user cookie or factor.
export function privatePortalRoute(path:string){
 return /^\/(?:login|logout|security|profile|mfa-enrollment|recover-account)(?:\/|\?|$)/.test(path)||
  /^\/customer\/[\w-]+\/requests\/[a-f0-9]{64}\/(?:review|confirm|approval-handoff)(?:\/|\?|$)/.test(path);
}
export function createPortalGateway(key:KeyObject,policy:()=>OwnerAuthorizationPolicy,transport:{port:number;proxyToken:string}){
 const forward=createOwnerGatewayConsoleForwarder(transport);
 function proof(ownerId:string,binding:string,method:string,path:string){
  const p=policy();
  if(ownerId!==p.ownerId)throw Error('Unknown owner');
  return issueOwnerGatewayProof(key,{ownerId,binding,authentication:'login',credentialRevision:p.credentialRevision,policyRevision:p.revision,expiresAt:new Date(Date.now()+10000).toISOString()},method,path);
 }
 return {
  revision:()=>policy().revision,
  forward(req:IncomingMessage,res:ServerResponse,id:string,binding:string){
   if(privatePortalRoute(req.url??''))throw Error('Protected route');
   return forward(req,res,proof(id,binding,req.method??'',req.url??''));
  },
  async receipt(id:string,customer:VendorCustomer,operator:VendorConsoleOperator,binding:string){
   if(!/^[a-f0-9]{64}$/.test(id)||!binding)return null;
   const path='/customer/'+encodeURIComponent(customer.id)+'/requests/'+id;
   const evidence=proof(operator.id,binding,'GET',path);
   const raw=await new Promise<string>((resolve,reject)=>{
    const fail=()=>reject(new Error('Receipt unavailable'));
    const req=request({hostname:'127.0.0.1',port:transport.port,path,method:'GET',agent:false,timeout:5000,headers:{host:'iassetsproadmin.lightworldtech.com','x-iassetspro-console-proxy':transport.proxyToken,'x-iassetspro-owner-proof':evidence}},resp=>{
     if(resp.statusCode!==200||!resp.headers['content-type']?.startsWith('application/json')){resp.resume();return fail();}
     let body='';resp.setEncoding('utf8');
     resp.on('data',c=>{body+=c;if(body.length>65536)resp.destroy();});
     resp.on('aborted',fail);resp.on('error',fail);resp.on('end',()=>resolve(body));
    });
    req.on('timeout',()=>req.destroy());req.on('error',fail);req.end();
   });
   const r=parseRequestReceipt(JSON.parse(raw));
   if(r.id!==id||!canReadRequest(r,customer,operator))throw Error('Request scope mismatch');
   return r;
  }
 };
}
export type PortalGateway=ReturnType<typeof createPortalGateway>;
