import {createOwnerSessions} from './vendor-console-session';
import {ownerLogin} from './vendor-console-login';
import {timingSafeEqual,randomBytes} from 'node:crypto';
import {page,listPage,detailPage,draftPage,requestsPage,mayReadRequests,ownerMenu,draftEnhancement} from './vendor-console-views';
import { authenticateConsoleOperator, canInspectCustomer, type VendorConsoleOperator } from './vendor-console-operators';
import { createLicenseDraft } from './vendor-license-draft';
import type { RequestStatus } from './vendor-request-status';
import type { RequestLedger, RequestReceipt } from './vendor-request-ledger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { VendorCustomer } from './vendor-customer-registry';
import type { inspectVendorCustomer } from './vendor-customer-inspection';

type Snapshot = Awaited<ReturnType<typeof inspectVendorCustomer>>;
export type ConsoleDependencies = { host: string; httpsProxy?: {host:string; token:string}; operators: () => VendorConsoleOperator[]; audit: (event: {operatorId:string;action:'list'|'inspect'|'draft'|'requests';customerId?:string;outcome:'allowed'|'denied'|'failed'}) => void; ledger: RequestLedger; statuses: (customer:VendorCustomer,receipts:RequestReceipt[])=>Promise<Map<string,RequestStatus>>; list: () => VendorCustomer[]; inspect: (customer: VendorCustomer) => Promise<Snapshot> };
function sendReceipt(res:ServerResponse,receipt:RequestReceipt){res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename=license-request-'+receipt.id+'.json');res.statusCode=200;res.end(JSON.stringify(receipt,null,2));}
async function readDraftForm(req:IncomingMessage){let size=0;const parts:Buffer[]=[];for await(const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=b.length;if(size>16384)throw new Error('Request too large');parts.push(b);}return new URLSearchParams(Buffer.concat(parts).toString('utf8'));}
export function createVendorConsoleHandler(deps:ConsoleDependencies){
 if(!/^127\.0\.0\.1:[0-9]+$/.test(deps.host))throw new Error('Loopback host required');
 const proxy=deps.httpsProxy;
 if(proxy&&(!/^iassetsproadmin\.lightworldtech\.com$/.test(proxy.host)||! /^[a-f0-9]{64}$/.test(proxy.token)))throw new Error('Invalid HTTPS proxy configuration');
 const expectedOrigin=proxy?'https://'+proxy.host:'http://'+deps.host;
 const trustedProxy=(req:IncomingMessage)=>{const value=req.headers['x-iassetspro-console-proxy'];return !!proxy&&req.headers.host===proxy.host&&typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&timingSafeEqual(Buffer.from(value),Buffer.from(proxy.token));};
 const sessions=createOwnerSessions();
 let loginWindow=Date.now(),failedLogins=0;
 let busy=false;
 return async(req:IncomingMessage,res:ServerResponse)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy',proxy?'same-origin':'no-referrer');res.setHeader('X-Frame-Options','DENY');
  let webOperator:VendorConsoleOperator|null=null;
  const send=(code:number,body:string)=>{
   if(webOperator&&body.includes('<!--OWNER-->')){res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");body=body.replace('<!--OWNER-->',ownerMenu(webOperator));}
   if(body.includes('id="license-form"')){const nonce=randomBytes(18).toString('base64');res.setHeader('Content-Security-Policy',`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);body=body.replace('</body>',`<script nonce="${nonce}">${draftEnhancement}</script></body>`);}
   res.statusCode=code;res.end(body);
  };
  const login=(code=200,error='')=>{const {html,nonce}=ownerLogin(error);res.setHeader('Content-Security-Policy',`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);res.statusCode=code;res.end(html);};
  const redirect=(location:string)=>{res.statusCode=303;res.setHeader('Location',location);res.end();};
  if(req.socket.remoteAddress!=='127.0.0.1'||(proxy?!trustedProxy(req):req.headers.host!==deps.host||!!req.headers['x-iassetspro-console-proxy'])||req.headers.forwarded||req.headers['x-forwarded-for']||req.headers['x-forwarded-host']||req.headers['x-forwarded-proto'])return send(403,page('Forbidden','<h1>Private connection required</h1>'));
  let operator:VendorConsoleOperator|null;
  try{
   const operators=deps.operators();
   if(proxy){
    if(req.url==='/login'&&req.method==='POST'){
     if(req.headers.origin!==expectedOrigin||req.headers['content-type']!=='application/x-www-form-urlencoded')return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
     if(Date.now()-loginWindow>=60000){loginWindow=Date.now();failedLogins=0;}
     if(failedLogins>=20){res.setHeader('Retry-After','60');return login(429,'Too many sign-in attempts. Please try again shortly.');}
     let form:URLSearchParams;try{form=await readDraftForm(req);}catch{return login(400,'Please check your sign-in details.');}
     const username=form.get('username'),password=form.get('password');
     const valid=[...form.keys()].length===2&&form.getAll('username').length===1&&form.getAll('password').length===1&&username&&password&&/^[A-Za-z0-9_-]{1,63}$/.test(username)&&/^[a-f0-9]{64}$/.test(password);
     const authenticated=valid?authenticateConsoleOperator('Basic '+Buffer.from(username+':'+password).toString('base64'),operators):null;
     if(!authenticated){failedLogins++;return login(401,'Username or password is incorrect.');}
     res.setHeader('Set-Cookie',sessions.issue(authenticated,req.headers.cookie));return redirect('/');
    }
    if(req.url==='/logout'&&req.method==='POST'){
     if(req.headers.origin!==expectedOrigin)return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
     res.setHeader('Set-Cookie',sessions.revoke(req.headers.cookie));return redirect('/login');
    }
    operator=sessions.get(req.headers.cookie,operators);
    if(!operator){if(req.method==='GET')return login();return login(401,'Your session has ended. Please sign in again.');}
    if(req.url==='/login'&&req.method==='GET')return redirect('/');
    webOperator=operator;
   }else{operator=authenticateConsoleOperator(req.headers.authorization,operators);if(!operator){res.setHeader('WWW-Authenticate','Basic realm="iAssetsPro private vendor console", charset="UTF-8"');return send(401,page('Authentication required','<h1>Operator authentication required</h1>'));}}
  }catch{return send(503,page('Unavailable','<h1>Operator registry unavailable</h1>'));}
  const draftPath=/^\/customer\/([a-zA-Z0-9_-]{1,63})\/license-draft$/.exec(req.url??'');
  if(req.method!=='GET'&&!(req.method==='POST'&&draftPath)){res.setHeader('Allow','GET');return send(405,page('Read only','<h1>Read-only console</h1>'));}
  if(draftPath&&req.method==='POST'&&(req.headers.origin!==expectedOrigin||req.headers['content-type']!=='application/x-www-form-urlencoded'))return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
  try{
   if(req.url==='/'){const customers=deps.list().filter(c=>canInspectCustomer(operator,c.id));deps.audit({operatorId:operator.id,action:'list',outcome:'allowed'});return send(200,listPage(customers));}
   if(draftPath){const customer=canInspectCustomer(operator,draftPath[1])&&Object.hasOwn(operator.requesterActors??{},draftPath[1])?deps.list().find(c=>c.id===draftPath[1]):undefined;
    if(!customer||customer.profile!=='full'){deps.audit({operatorId:operator.id,action:'draft',customerId:draftPath[1],outcome:'denied'});return send(404,page('Not found','<h1>License request unavailable</h1>'));}
    if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;
    try{const snapshot=await deps.inspect(customer);if(req.method==='GET'){res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");return send(200,draftPage(snapshot,operator));}
      let draft,form:URLSearchParams|undefined;try{form=await readDraftForm(req);draft=createLicenseDraft(customer,operator,snapshot,form);}catch{deps.audit({operatorId:operator.id,action:'draft',customerId:customer.id,outcome:'denied'});return send(400,draftPage(snapshot,operator,form,true));}
      const receipt=deps.ledger.submit(draft);deps.audit({operatorId:operator.id,action:'draft',customerId:customer.id,outcome:'allowed'});return sendReceipt(res,receipt);
    }finally{busy=false;}}
   const requests=/^\/customer\/([a-zA-Z0-9_-]{1,63})\/requests(?:\/([a-f0-9]{64}))?$/.exec(req.url??'');
   if(requests){const customer=canInspectCustomer(operator,requests[1])&&mayReadRequests(operator,requests[1])?deps.list().find(c=>c.id===requests[1]):undefined;
    if(!customer){deps.audit({operatorId:operator.id,action:'requests',customerId:requests[1],outcome:'denied'});return send(404,page('Not found','<h1>Request register unavailable</h1>'));}
    if(requests[2]){const receipt=deps.ledger.get(requests[2],customer,operator);if(!receipt){deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'denied'});return send(404,page('Not found','<h1>Request unavailable</h1>'));}deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'allowed'});return sendReceipt(res,receipt);}
    const all=deps.ledger.list(customer,operator),receipts=all.slice(0,100);if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;try{let statuses:Map<string,RequestStatus>;try{statuses=await deps.statuses(customer,receipts);}catch{statuses=new Map(receipts.map(r=>[r.id,'unavailable']));deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'failed'});}deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'allowed'});return send(200,requestsPage(customer,operator,receipts,statuses,all.length));}finally{busy=false;}}
   const match=/^\/customer\/([a-zA-Z0-9_-]{1,63})$/.exec(req.url??'');
   if(!match)return send(404,page('Not found','<h1>Page not found</h1>'));
   const customer=canInspectCustomer(operator,match[1])?deps.list().find(c=>c.id===match[1]):undefined;
   if(!customer){deps.audit({operatorId:operator.id,action:'inspect',customerId:match[1],outcome:'denied'});return send(404,page('Not found','<h1>Installation not registered</h1>'));}
   if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1><p><a href="/">Return to installations</a></p>'));
   busy=true;
   try{const html=detailPage(await deps.inspect(customer),operator);deps.audit({operatorId:operator.id,action:'inspect',customerId:customer.id,outcome:'allowed'});return send(200,html);}catch{deps.audit({operatorId:operator.id,action:'inspect',customerId:customer.id,outcome:'failed'});throw new Error('Inspection unavailable');}finally{busy=false;}
  }catch{return send(503,page('Unavailable','<h1>Inspection unavailable</h1><p>Check the private registry and database identity with the operator.</p><p><a href="/">Return to installations</a></p>'));}
 };
}
