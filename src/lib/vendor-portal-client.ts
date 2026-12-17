import {request} from 'node:http';
import type {PortalOwnerReview} from './vendor-integrated-owner';

export const portalSocket='/run/iassetspro-portal-issuer-gtp/issuer.sock';
export type PortalContext={customerId:string;requestId:string;ownerId:string;sessionBinding:string};
export type PortalCommand=PortalContext&({action:'begin'}|{action:'confirm';challengeId:string;reviewFingerprint:string;confirmed:boolean;factor:string});
export type PortalResult={state:'review';item:PortalOwnerReview}|{state:'pending'|'blocked'};
export type PortalClient={customerId:string;send:(command:PortalCommand)=>Promise<PortalResult>};

// Only a private socket and an exact request identifier. The web process never
// receives signing material, a write connection, or a raw authorization envelope.
export function createPortalClient():PortalClient{
 return {customerId:'gtp',send:command=>new Promise((resolve,reject)=>{
  const fail=()=>reject(new Error('License verification unavailable'));
  const req=request({socketPath:portalSocket,path:'/',method:'POST',agent:false,headers:{'Content-Type':'application/json'}},res=>{
   let body='';res.setEncoding('utf8');
   res.on('data',chunk=>{body+=chunk;if(body.length>131072)res.destroy();});
   res.on('error',fail);res.on('aborted',fail);
   res.on('end',()=>{try{
    if(res.statusCode!==200)return fail();
    const v=JSON.parse(body);
    if(v.state==='review'&&command.action==='begin'&&v.item.review.requestId===command.requestId&&v.item.review.customerId===command.customerId)return resolve(v);
    if(v.state==='pending'||v.state==='blocked')return resolve(v);
    fail();
   }catch{fail();}});
  });
  req.setTimeout(9000,()=>req.destroy());req.on('error',fail);req.end(JSON.stringify(command));
 })};
}
