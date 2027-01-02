import {createCustomerRenewalDraft} from './vendor-module-renewal-draft';
import {customerRenewalInbox,activeWorkspaceNavigation,renewalNotifier,renewalNotificationEnhancement,type VendorRenewalEntry} from './vendor-console-views';
import type {VendorRenewalRequest} from './vendor-customer-renewals';
import {privatePortalRoute,type PortalGateway} from './vendor-portal-gateway';
import {ownerProfileForm,type OwnerProfileStore} from './vendor-owner-profile';
import {reviewCommercialRequest,type CommercialRequestRegister} from './vendor-commercial-requests';
import {commercialRequestsPage,commercialRequestPage} from './vendor-commercial-request-views';
import type {OwnerTransactionReview} from './vendor-owner-review';
import {mayQueueExecution,type ExecutionQueue} from './vendor-execution-queue';
import {vendorPageGuide} from './vendor-page-guide';
import {mayPrepareCommercialRequest,prepareSettlementDraft,mayPrepareCatalog,billingDraftOptions,prepareBillingDraft,type BillingDraftKind} from './vendor-commercial-draft';
import {commercialInvoiceDetail,commercialInvoicePage} from './vendor-commercial-aging';
import {commercialInvoiceStatement,commercialSettlementStatement,commercialRenewalStatement} from './vendor-commercial-statement';
import {commercialCustomerView} from './vendor-commercial-journal';
import {createOwnerSessions} from './vendor-console-session';
import {verifyOwnerPassword,type OwnerPasswordStore} from './vendor-owner-password-store';
import {ownerPasswordForm} from './vendor-owner-security-forms';
import type {ApprovalHandoffStore} from './vendor-approval-handoff';
import type {ApprovalAuthority} from './vendor-license-approval';
import {contractOptions,validateContractReference,type ContractReference} from './vendor-contract-references';
import {ownerLogin} from './vendor-console-login';
import type {OwnerMfaStore,OwnerMfaMode} from './vendor-owner-mfa-store';
import {timingSafeEqual,randomBytes} from 'node:crypto';
import {page,listPage,contractIndexPage,detailPage,draftPage,requestsPage,mayReadRequests,ownerMenu,draftEnhancement,customerSearchEnhancement,portfolioPage,securityPage,ownerProfilePage,portalReviewPage,receiptReviewPage,commercialPage,invoiceDetailPage,commercialSettlementDraftPage,commercialBillingDraftPage,type PortfolioEntry,type ContractIndexEntry,approvalHandoffPage} from './vendor-console-views';
import { authenticateConsoleOperator, canInspectCustomer, type VendorConsoleOperator } from './vendor-console-operators';
import { createLicenseDraft } from './vendor-license-draft';
import type { RequestStatus } from './vendor-request-status';
import type { RequestLedger, RequestReceipt } from './vendor-request-ledger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { VendorCustomer } from './vendor-customer-registry';
import type { inspectVendorCustomer } from './vendor-customer-inspection';

type Snapshot = Awaited<ReturnType<typeof inspectVendorCustomer>>;
export type ConsoleDependencies = { gateway?:PortalGateway; gatewayIdentity?:(proof:unknown,method:string,target:string)=>string|null; portal?:import('./vendor-portal-client').PortalClient; host: string; httpsProxy?: {host:string; token:string}; operators: () => VendorConsoleOperator[]; mfa?:OwnerMfaStore; passwords?:OwnerPasswordStore; profiles?:OwnerProfileStore; audit: (event: {operatorId:string;action:'list'|'inspect'|'draft'|'requests'|'overview'|'sessions-revoked'|'login'|'logout'|'review'|'commercial'|'commercial-draft'|'mfa-enroll'|'mfa-recovery'|'approval-handoff'|'execution-queue'|'password-change'|'profile-update'|'license-confirm';customerId?:string;outcome:'allowed'|'denied'|'failed'}) => void; renewals?:(customer:VendorCustomer)=>Promise<VendorRenewalRequest[]|null>; renewalCount?:(customer:VendorCustomer)=>Promise<number|null>; commercialJournal?:()=>unknown; commercialRequests?:CommercialRequestRegister; contracts?:()=>ContractReference[]; ownerReview?:(customer:VendorCustomer,receipt:RequestReceipt)=>OwnerTransactionReview|null; ownerBrokerEnabled?:boolean; executionQueue?:ExecutionQueue; approvalHandoff?:{store:ApprovalHandoffStore;authorities:()=>ApprovalAuthority[];target:(customer:VendorCustomer)=>{host:string;port:number;database:string}}; ledger: RequestLedger; statuses: (customer:VendorCustomer,receipts:RequestReceipt[])=>Promise<Map<string,RequestStatus>>; list: () => VendorCustomer[]; inspect: (customer: VendorCustomer) => Promise<Snapshot> };
function sendReceipt(res:ServerResponse,receipt:RequestReceipt){res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename=license-request-'+receipt.id+'.json');res.statusCode=200;res.end(JSON.stringify(receipt,null,2));}
async function readDraftForm(req:IncomingMessage,limit=16384){let size=0;const parts:Buffer[]=[];for await(const chunk of req){const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=b.length;if(size>limit)throw new Error('Request too large');parts.push(b);}return new URLSearchParams(Buffer.concat(parts).toString('utf8'));}
export function createVendorConsoleHandler(deps:ConsoleDependencies){
 if(!/^127\.0\.0\.1:[0-9]+$/.test(deps.host))throw new Error('Loopback host required');
 const proxy=deps.httpsProxy;
 if(proxy&&(!/^iassetsproadmin\.lightworldtech\.com$/.test(proxy.host)||! /^[a-f0-9]{64}$/.test(proxy.token)))throw new Error('Invalid HTTPS proxy configuration');
 const expectedOrigin=proxy?'https://'+proxy.host:'http://'+deps.host;
 const trustedProxy=(req:IncomingMessage)=>{const value=req.headers['x-iassetspro-console-proxy'];return !!proxy&&req.headers.host===proxy.host&&typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&timingSafeEqual(Buffer.from(value),Buffer.from(proxy.token));};
 if((deps.gateway||deps.gatewayIdentity)&&!proxy||deps.gatewayIdentity&&(deps.gateway||deps.portal||deps.passwords||deps.mfa))throw Error('Separate gateway and view services required');
 const sessions=createOwnerSessions(Date.now,deps.gateway?.revision);
 let loginWindow=Date.now(),failedLogins=0;
 let busy=false,notificationBusy=false;
 return async(req:IncomingMessage,res:ServerResponse)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy',proxy?'same-origin':'no-referrer');res.setHeader('X-Frame-Options','DENY');
  let webOperator:VendorConsoleOperator|null=null;let authenticated=false;
  const send=(code:number,body:string)=>{
   if(webOperator&&body.includes('<!--OWNER-->')){res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");body=body.replace('<!--OWNER-->',ownerMenu(webOperator));if(code===200&&req.method==='GET')body=body.replace('<!--PAGE-GUIDE-->',vendorPageGuide(req.url??''));}
   const signedIn=!!webOperator||authenticated;
   if(signedIn)body=activeWorkspaceNavigation(body,req.url??'');
   const notify=signedIn&&!!(deps.renewalCount||deps.gateway)&&body.includes('<!--RENEWAL-NOTIFIER-->');
   if(notify)body=body.replace('<!--RENEWAL-NOTIFIER-->',renewalNotifier);
   const scripts=[...(body.includes('id="license-form"')?[draftEnhancement]:body.includes('id="customer-search"')?[customerSearchEnhancement]:[]),...(notify?[renewalNotificationEnhancement]:[])];
   if(scripts.length){const nonce=randomBytes(18).toString('base64');res.setHeader('Content-Security-Policy',`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';${notify?" connect-src 'self';":''} base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);body=body.replace('</body>',scripts.map(s=>`<script nonce="${nonce}">${s}</script>`).join('')+'</body>');}
   res.statusCode=code;res.end(body);
  };
  // Only authentication endpoints use the query-free path. Preserve query semantics elsewhere.
  const authPath=(req.url??'').split('?',1)[0];
  const mode:OwnerMfaMode=authPath==='/mfa-enrollment'?'enroll':authPath==='/recover-account'?'recover':'login';
  const login=(code=200,error='')=>{const {html,nonce}=ownerLogin(error,mode);res.setHeader('Content-Security-Policy',`default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);res.statusCode=code;res.end(html);};
  const redirect=(location:string)=>{res.statusCode=303;res.setHeader('Location',location);res.end();};
  if(req.socket.remoteAddress!=='127.0.0.1'||(proxy?!trustedProxy(req):req.headers.host!==deps.host||!!req.headers['x-iassetspro-console-proxy'])||req.headers.forwarded||req.headers['x-forwarded-for']||req.headers['x-forwarded-host']||req.headers['x-forwarded-proto'])return send(403,page('Forbidden','<h1>Private connection required</h1>'));
  let operator:VendorConsoleOperator|null;
  try{
   const operators=deps.operators();
   if(deps.gatewayIdentity){
    if(req.headers.cookie||req.headers.authorization||privatePortalRoute(req.url??''))return send(403,page('Forbidden','<h1>Protected gateway route</h1>'));
    const id=deps.gatewayIdentity(req.headers['x-iassetspro-owner-proof'],req.method??'',req.url??'');
    operator=id?operators.find(o=>o.id===id)??null:null;
    if(!operator)return send(401,page('Unauthorized','<h1>Gateway identity required</h1>'));
    webOperator=operator;
   }else if(proxy){
    if((authPath==='/login'||mode!=='login')&&req.method==='POST'){
     if(req.headers.origin!==expectedOrigin||req.headers['content-type']!=='application/x-www-form-urlencoded')return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
     if(Date.now()-loginWindow>=60000){loginWindow=Date.now();failedLogins=0;}
     if(failedLogins>=20){res.setHeader('Retry-After','60');return login(429,'Too many sign-in attempts. Please try again shortly.');}
     let form:URLSearchParams;try{form=await readDraftForm(req);}catch{return login(400,'Please check your sign-in details.');}
     const username=form.get('username'),password=form.get('password'),factor=form.get('factor')??'';
     const valid=[...form.keys()].every(k=>['username','password','factor'].includes(k))&&form.getAll('factor').length<=1&&form.getAll('username').length===1&&form.getAll('password').length===1&&username&&password&&/^[A-Za-z0-9_-]{1,63}$/.test(username)&&password.length<=128&&Buffer.byteLength(password,'utf8')<=256;
     const matched=valid?operators.find(o=>o.id===username):undefined;
     const authenticated=matched&&verifyOwnerPassword(matched,password!)?matched:null;
     if(!authenticated){failedLogins++;deps.audit({operatorId:'unauthenticated',action:'login',outcome:'denied'});return login(401,'Username or password is incorrect.');}
     const mfaAction=mode==='enroll'?'mfa-enroll':mode==='recover'?'mfa-recovery':'login';
     if(authenticated.mfaGeneration){
      if(!deps.mfa?.verify(authenticated.id,authenticated.mfaGeneration,mode,factor)){failedLogins++;deps.audit({operatorId:authenticated.id,action:mfaAction,outcome:'denied'});return login(401,'Sign-in verification failed. Check your credentials and authenticator or recovery code.');}
      if(mode!=='login')sessions.revokeAll(authenticated);
     }else if(mode!=='login'||factor!==''){failedLogins++;deps.audit({operatorId:authenticated.id,action:mfaAction,outcome:'denied'});return login(401,'Sign-in verification failed.');}
     res.setHeader('Set-Cookie',sessions.issue(authenticated,req.headers.cookie,mode));deps.audit({operatorId:authenticated.id,action:mfaAction,outcome:'allowed'});return redirect(mode==='login'?'/overview':'/security');
    }
    if(req.url==='/logout'&&req.method==='POST'){
     if(req.headers.origin!==expectedOrigin)return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
     const current=sessions.get(req.headers.cookie,operators);res.setHeader('Set-Cookie',sessions.revoke(req.headers.cookie));if(current)deps.audit({operatorId:current.id,action:'logout',outcome:'allowed'});return redirect('/login');
    }
    operator=sessions.get(req.headers.cookie,operators);
    if(!operator){if(req.method==='GET')return login();return login(401,'Your session has ended. Please sign in again.');}
    if(operator.mfaGeneration&&deps.mfa?.status(operator.id,operator.mfaGeneration).status!=='active'){res.setHeader('Set-Cookie',sessions.revoke(req.headers.cookie));return login(401,'Your session requires authenticator verification.');}
    if(req.method==='GET'&&(authPath==='/login'||mode!=='login'))return redirect(mode==='login'?'/overview':'/security');
    webOperator=operator;
    if(deps.gateway&&!privatePortalRoute(req.url??'')){
     const binding=sessions.binding(req.headers.cookie);
     if(!binding)return redirect('/security');
     try{await deps.gateway.forward(req,res,operator.id,binding);}
     catch{if(!res.headersSent)return send(503,page('Unavailable','<h1>Customer information is unavailable</h1>'));res.destroy();}
     return;
    }
    if(req.url==='/profile'||req.url==='/profile?saved=1'){
     const current=operator;
     if(req.method==='GET'){
      try{return send(200,ownerProfilePage(current,deps.profiles?.read(current.id)??null,req.url==='/profile?saved=1'&&deps.profiles?'Profile updated.':''));}
      catch{return send(503,ownerProfilePage(current,null,'Profile storage unavailable.',true));}
     }
     if(req.method!=='POST'||req.url!=='/profile'){res.setHeader('Allow','GET, POST');return send(405,page('Method not allowed','<h1>Method not allowed</h1>'));}
     if(req.headers.origin!==expectedOrigin||req.headers['content-type']!=='application/x-www-form-urlencoded')return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
     if(!deps.profiles)return send(503,ownerProfilePage(current,null));
     let profile;try{profile=ownerProfileForm(await readDraftForm(req,4096));}catch{return send(400,ownerProfilePage(current,deps.profiles.read(current.id),'Check the length and format of your personal details.',true));}
     // Recheck the authenticated session after asynchronous form parsing.
     if(sessions.get(req.headers.cookie,deps.operators())?.id!==current.id)return login(401,'Your session has ended. Please sign in again.');
     try{deps.profiles.save(current.id,profile);deps.audit({operatorId:current.id,action:'profile-update',outcome:'allowed'});return redirect('/profile?saved=1');}
     catch{deps.audit({operatorId:current.id,action:'profile-update',outcome:'failed'});return send(503,ownerProfilePage(current,null,'Profile could not be saved. Reopen your profile before retrying.',true));}
    }
    if(req.url==='/security/change-password'&&req.method==='POST'){
     if(req.headers.origin!==expectedOrigin||req.headers['content-type']!=='application/x-www-form-urlencoded')return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
     if(!operator.passwordManagement||!deps.passwords)return send(403,page('Unavailable','<h1>Password management not commissioned</h1>'));
     const current=operator;
     const security=(status:number,message:string)=>send(status,securityPage(current,sessions.count(current),current.mfaGeneration?deps.mfa?.status(current.id,current.mfaGeneration):undefined,true,message));
     if(Date.now()-loginWindow>=60000){loginWindow=Date.now();failedLogins=0;}
     if(failedLogins>=20){res.setHeader('Retry-After','60');return security(429,'Too many attempts. Please try again shortly.');}
     let form;try{form=ownerPasswordForm(await readDraftForm(req));}catch{failedLogins++;return security(400,'Use matching passwords of 16–128 characters with at least eight distinct characters.');}
     const ok=deps.passwords.rotate(current,form.newPassword,()=>verifyOwnerPassword(current,form.currentPassword)&&(current.mfaGeneration?!!deps.mfa?.verify(current.id,current.mfaGeneration,'login',form.factor):form.factor===''));
     if(!ok){failedLogins++;deps.audit({operatorId:current.id,action:'password-change',outcome:'denied'});return security(401,'Password change could not be verified. Use a different new password and fresh credentials.');}
     res.setHeader('Set-Cookie',sessions.revokeAll(current));deps.audit({operatorId:current.id,action:'password-change',outcome:'allowed'});return redirect('/login');
    }
    if(req.url==='/security/revoke-sessions'&&req.method==='POST'){if(req.headers.origin!==expectedOrigin)return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));res.setHeader('Set-Cookie',sessions.revokeAll(operator));deps.audit({operatorId:operator.id,action:'sessions-revoked',outcome:'allowed'});return redirect('/login');}
   }else{operator=authenticateConsoleOperator(req.headers.authorization,operators);if(!operator||operator.mfaGeneration){res.setHeader('WWW-Authenticate','Basic realm="iAssetsPro private vendor console", charset="UTF-8"');return send(401,page('Authentication required','<h1>Operator authentication required</h1>'));}}
  }catch{return send(503,page('Unavailable','<h1>Operator registry unavailable</h1>'));}
  authenticated=true;
  const confirmPath=proxy&&deps.portal?/^\/customer\/([A-Za-z0-9_-]{1,63})\/requests\/([a-f0-9]{64})\/confirm$/.exec(req.url??''):null;
  const handoffPath=/^\/customer\/([A-Za-z0-9_-]{1,63})\/requests\/([a-f0-9]{64})\/approval-handoff$/.exec(req.url??'');
  const renewalReviewPath=/^\/customer\/([a-zA-Z0-9_-]{1,63})\/renewal-requests\/([a-f0-9-]{36})\/review$/.exec(req.url??'');
  const draftPath=/^\/customer\/([a-zA-Z0-9_-]{1,63})\/license-draft(?:\?renew=([a-z][a-z0-9_]{0,63})|\?reference=([A-Za-z0-9_-]{1,128})|\?review=(1))?$/.exec(req.url??'');
  const settlementDraftPath=/^\/commercial\/customer\/([A-Za-z0-9_-]{1,63})\/invoice\/([A-Za-z0-9_-]{1,128})\/settlement-draft$/.exec(req.url??'');
  const billingPath=/^\/commercial\/customer\/([A-Za-z0-9_-]{1,63})\/(subscription|invoice)-draft$/.exec(req.url??'');
  const priceDraft=req.url==='/commercial/catalog/price-draft';
  if(req.method!=='GET'&&!(req.method==='POST'&&(draftPath||settlementDraftPath||billingPath||priceDraft||handoffPath||confirmPath||renewalReviewPath))){res.setHeader('Allow','GET');return send(405,page('Read only','<h1>Read-only console</h1>'));}
  if((draftPath||settlementDraftPath||billingPath||priceDraft||handoffPath||confirmPath||renewalReviewPath)&&req.method==='POST'&&(req.headers.origin!==expectedOrigin||req.headers['content-type']!=='application/x-www-form-urlencoded'))return send(403,page('Forbidden','<h1>Same-origin form required</h1>'));
  try{
   if(req.url==='/notifications/renewals'){
    const scoped=deps.list().filter(c=>canInspectCustomer(operator,c.id)&&mayReadRequests(operator,c.id));
    if(notificationBusy){return send(503,page('Busy','<h1>Renewal count temporarily unavailable</h1>'));}
    notificationBusy=true;
    try{
     let pending=0,observed=0;const start=Date.now();
     for(const c of scoped.slice(0,25)){
      if(!deps.renewalCount||Date.now()-start>=7000)break;
      try{const n=await deps.renewalCount(c);if(n!==null&&Number.isSafeInteger(n)&&n>=0&&Number.isSafeInteger(pending+n)){pending+=n;observed++;}}
      catch{deps.audit({operatorId:operator.id,action:'requests',customerId:c.id,outcome:'failed'});}
     }
     res.setHeader('Content-Type','application/json; charset=utf-8');res.statusCode=200;res.end(JSON.stringify({pending,complete:observed===scoped.length,observed,total:scoped.length}));return;
    }finally{notificationBusy=false;}
   }
   if(confirmPath){
    const id=confirmPath[1],requestId=confirmPath[2],client=deps.portal;
    const c=client?.customerId===id&&canInspectCustomer(operator,id)&&mayReadRequests(operator,id)?deps.list().find(x=>x.id===id):undefined;
    const r=c?deps.gateway?await deps.gateway.receipt(requestId,c,operator,sessions.binding(req.headers.cookie)??''):deps.ledger.get(requestId,c,operator):null;
    const binding=sessions.binding(req.headers.cookie);
    if(req.method!=='POST'||!client||!c||c.profile!=='full'||!binding||!operator.mfaGeneration||!r||r.draft.requestedBy!==operator.id||operator.requesterActors?.[id]!==r.draft.manifest.actorId){
     deps.audit({operatorId:operator.id,action:'license-confirm',customerId:id,outcome:'denied'});
     return send(403,page('Unavailable','<h1>Sign in as the Super Admin who created this request</h1>'));
    }
    const path='/customer/'+encodeURIComponent(id)+'/requests/'+requestId+'/review';
    try{
     const form=await readDraftForm(req,1024);
     const challengeId=form.get('challengeId')??'',reviewFingerprint=form.get('reviewFingerprint')??'',factor=form.get('factor')??'';
     if([...form.keys()].sort().join(',')!=='challengeId,confirmed,factor,reviewFingerprint'||form.get('confirmed')!=='yes'||! /^[a-f0-9]{64}$/.test(challengeId)||! /^[a-f0-9]{64}$/.test(reviewFingerprint)||! /^\d{6}$/.test(factor))throw Error('Exact confirmation required');
     if((await deps.statuses(c,[r])).get(r.id)!=='not-confirmed'||sessions.get(req.headers.cookie,deps.operators())?.id!==operator.id||sessions.binding(req.headers.cookie)!==binding)throw Error('Review no longer current');
     const result=await client.send({action:'confirm',customerId:id,requestId,ownerId:operator.id,sessionBinding:binding,challengeId,reviewFingerprint,factor,confirmed:true},r);
     if(result.state!=='pending')throw Error('Confirmation unavailable');
     deps.audit({operatorId:operator.id,action:'license-confirm',customerId:id,outcome:'allowed'});
     return redirect(path);
    }catch{
     deps.audit({operatorId:operator.id,action:'license-confirm',customerId:id,outcome:'failed'});
     return send(409,page('Check confirmation','<h1>Confirmation could not be verified</h1><p>Check the request status first. If confirmation is still available, use a fresh Super Admin authenticator code.</p><a class="btn" href="'+path+'">Check request status</a>'));
    }
   }
   if(handoffPath){
    const c=proxy&&deps.approvalHandoff&&canInspectCustomer(operator,handoffPath[1])&&mayReadRequests(operator,handoffPath[1])?deps.list().find(c=>c.id===handoffPath[1]):undefined;
    const receipt=c?deps.ledger.get(handoffPath[2],c,operator):null;
    if(!c||!receipt||!deps.approvalHandoff){deps.audit({operatorId:operator.id,action:'approval-handoff',outcome:'denied'});return send(404,page('Not found','<h1>Approval handoff unavailable</h1>'));}
    const h=deps.approvalHandoff;
    if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;
    try{
     const status=(await deps.statuses(c,[receipt])).get(receipt.id)??'unavailable';
     const canQueue=!!deps.executionQueue&&mayQueueExecution(operator,c,receipt);
     const show=(code:number,error='')=>send(code,approvalHandoffPage(c,operator,receipt,status,h.store.list(receipt),error,canQueue?deps.executionQueue!.list(receipt).map(j=>j.fingerprint):[],canQueue));
     if(req.method==='GET'){deps.audit({operatorId:operator.id,action:'approval-handoff',customerId:c.id,outcome:'allowed'});return show(200);}
     if(status!=='not-confirmed')return show(409,'Execution is already recorded or evidence is unavailable. Reconcile before submitting.');
     try{
      const form=await readDraftForm(req,393216);
      if(form.has('dispatchFingerprint')){
       const fingerprint=form.get('dispatchFingerprint');
       if(!canQueue||!fingerprint||!/^[a-f0-9]{64}$/.test(fingerprint)||[...form.keys()].length!==1)throw new Error('Invalid execution dispatch');
       const matching=h.store.list(receipt).filter(r=>r.fingerprint===fingerprint);
       if(matching.length!==1)throw new Error('Exact approved handoff required');
       deps.executionQueue!.submit(receipt,matching[0],h.authorities(),c,h.target(c),operator);
       deps.audit({operatorId:operator.id,action:'execution-queue',customerId:c.id,outcome:'allowed'});
       return redirect(req.url!);
      }

      if([...form.keys()].length!==1||form.getAll('envelope').length!==1||!form.get('envelope')||Buffer.byteLength(form.get('envelope')!)>131072)throw new Error('Invalid signed envelope form');
      h.store.submit(receipt,JSON.parse(form.get('envelope')!),h.authorities(),c,h.target(c),operator.id);
     }catch{deps.audit({operatorId:operator.id,action:'approval-handoff',customerId:c.id,outcome:'denied'});return show(400,'The approval or execution request could not be verified for this receipt and target. Check both signatures, dates and reviewed plan.');}
     deps.audit({operatorId:operator.id,action:'approval-handoff',customerId:c.id,outcome:'allowed'});return redirect(req.url!);
    }finally{busy=false;}
   }
   const commercialRequestPath=/^\/commercial\/requests(?:\/([a-f0-9]{64})(?:\/(download))?)?$/.exec(req.url??'');
   const saved=proxy?deps.commercialRequests:undefined;
   if(commercialRequestPath){
    if(!saved||!operator.commercialCustomers?.length)return send(404,page('Not found','<h1>Commercial requests unavailable</h1>'));
    const customers=new Set(deps.list().map(c=>c.id));
    const [,key,download]=commercialRequestPath;
    if(!key){const records=saved.list(operator,customers);deps.audit({operatorId:operator.id,action:'commercial',outcome:'allowed'});return send(200,commercialRequestsPage(records));}
    const r=saved.get(key,operator,customers);if(!r)return send(404,page('Not found','<h1>Commercial request unavailable</h1>'));
    deps.audit({operatorId:operator.id,action:'commercial',outcome:'allowed'});
    if(download){res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename=commercial-request-'+r.id+'.json');res.statusCode=200;res.end(JSON.stringify(r,null,2));return;}
    return send(200,commercialRequestPage(r,reviewCommercialRequest(r,deps.commercialJournal?.(),customers)));
   }
   if(billingPath||priceDraft){
    const customerId=priceDraft?null:billingPath![1],kind=(priceDraft?'price':billingPath![2]) as BillingDraftKind;
    if(customerId===null?!mayPrepareCatalog(operator):!mayPrepareCommercialRequest(operator,customerId)){deps.audit({operatorId:operator.id,action:'commercial-draft',outcome:'denied'});return send(404,page('Not found','<h1>Billing request unavailable</h1>'));}
    const journal=deps.commercialJournal?.();if(journal===undefined)throw new Error('Commercial evidence unavailable');
    const customers=new Set(deps.list().map(c=>c.id)),now=new Date();if(customerId!==null&&!customers.has(customerId))return send(404,page('Not found','<h1>Customer unavailable</h1>'));
    const options=billingDraftOptions(journal,customers,operator,customerId,now);
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if(req.method==='GET')return send(200,commercialBillingDraftPage(kind,customerId,options,false,!!saved));
    let draft;try{draft=prepareBillingDraft(journal,customers,operator,kind,customerId,await readDraftForm(req),now);}catch{deps.audit({operatorId:operator.id,action:'commercial-draft',outcome:'denied'});return send(400,commercialBillingDraftPage(kind,customerId,options,true,!!saved));}
    if(saved){try{const r=saved.submit(draft,journal,customers,operator,now);deps.audit({operatorId:operator.id,action:'commercial-draft',outcome:'allowed',...(customerId?{customerId}:{})});return redirect('/commercial/requests/'+r.id);}catch{deps.audit({operatorId:operator.id,action:'commercial-draft',outcome:'failed'});return send(503,page('Unavailable','<h1>Private request register unavailable</h1><p>Check saved requests before retrying. No commercial event has been applied.</p>'));}}
    deps.audit({operatorId:operator.id,action:'commercial-draft',outcome:'allowed',...(customerId?{customerId}:{})});
    res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename=iassetspro-unsigned-billing-request.json');res.statusCode=200;res.end(JSON.stringify(draft,null,2));return;
   }
   if(settlementDraftPath){
    const [,customerId,invoiceId]=settlementDraftPath;
    if(!mayPrepareCommercialRequest(operator,customerId)){deps.audit({operatorId:operator.id,action:'commercial-draft',customerId,outcome:'denied'});return send(404,page('Not found','<h1>Settlement request unavailable</h1>'));}
    const journal=deps.commercialJournal?.();if(journal===undefined)throw new Error('Commercial evidence unavailable');
    const customers=new Set(deps.list().map(c=>c.id)),now=new Date(),view=commercialCustomerView(journal,customers,[customerId],now),detail=commercialInvoiceDetail(view,customerId,invoiceId,now);
    if(!detail)return send(404,page('Not found','<h1>Invoice unavailable</h1>'));
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if(req.method==='GET')return send(200,commercialSettlementDraftPage(detail,false,!!saved));
    let draft;try{draft=prepareSettlementDraft(journal,customers,operator,detail.invoice,await readDraftForm(req),now);}catch{deps.audit({operatorId:operator.id,action:'commercial-draft',customerId,outcome:'denied'});return send(400,commercialSettlementDraftPage(detail,true,!!saved));}
    if(saved){try{const r=saved.submit(draft,journal,customers,operator,now);deps.audit({operatorId:operator.id,action:'commercial-draft',customerId,outcome:'allowed'});return redirect('/commercial/requests/'+r.id);}catch{deps.audit({operatorId:operator.id,action:'commercial-draft',outcome:'failed'});return send(503,page('Unavailable','<h1>Private request register unavailable</h1><p>Check saved requests before retrying. No commercial event has been applied.</p>'));}}
    deps.audit({operatorId:operator.id,action:'commercial-draft',customerId,outcome:'allowed'});
    res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Content-Disposition','attachment; filename=iassetspro-unsigned-settlement-request.json');res.statusCode=200;res.end(JSON.stringify(draft,null,2));return;
   }
   const commercialList=/^\/commercial(?:\?offset=(0|[1-9][0-9]{0,4}))?$/.exec(req.url??'');
   const invoicePath=/^\/commercial\/customer\/([A-Za-z0-9_-]{1,63})\/invoice\/([A-Za-z0-9_-]{1,128})$/.exec(req.url??'');
   if(commercialList||invoicePath||req.url==='/commercial/invoices.csv'||req.url==='/commercial/settlements.csv'||req.url==='/commercial/renewals.csv'){
    if(!operator.commercialCustomers?.length){deps.audit({operatorId:operator.id,action:'commercial',outcome:'denied'});return send(404,page('Not found','<h1>Commercial workspace unavailable</h1>'));}
    if(invoicePath&&(!operator.commercialCustomers.includes(invoicePath[1])||!canInspectCustomer(operator,invoicePath[1]))){deps.audit({operatorId:operator.id,action:'commercial',outcome:'denied'});return send(404,page('Not found','<h1>Invoice unavailable</h1>'));}
    try{const journal=deps.commercialJournal?.();if(journal===undefined)throw new Error('Commercial records unavailable');const customers=deps.list();const now=new Date(),view=commercialCustomerView(journal,new Set(customers.map(c=>c.id)),operator.commercialCustomers.filter(id=>canInspectCustomer(operator!,id)),now);if(req.url==='/commercial/invoices.csv'||req.url==='/commercial/settlements.csv'||req.url==='/commercial/renewals.csv'){const settlement=req.url==='/commercial/settlements.csv',renewal=req.url==='/commercial/renewals.csv';const statement=renewal?commercialRenewalStatement(view,now):settlement?commercialSettlementStatement(view,now):commercialInvoiceStatement(view,now);deps.audit({operatorId:operator.id,action:'commercial',outcome:'allowed'});res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition',renewal?'attachment; filename=iassetspro-renewal-followup.csv':settlement?'attachment; filename=iassetspro-recorded-settlements.csv':'attachment; filename=iassetspro-recorded-invoices.csv');res.statusCode=200;res.end(statement);return;}if(invoicePath){const detail=commercialInvoiceDetail(view,invoicePath[1],invoicePath[2],now);if(!detail){deps.audit({operatorId:operator.id,action:'commercial',outcome:'denied'});return send(404,page('Not found','<h1>Invoice unavailable</h1>'));}deps.audit({operatorId:operator.id,action:'commercial',outcome:'allowed'});return send(200,invoiceDetailPage(detail,mayPrepareCommercialRequest(operator,invoicePath[1])));}const offset=Number(commercialList?.[1]??0);try{commercialInvoicePage(view,offset);}catch{return send(404,page('Not found','<h1>Invoice page unavailable</h1>'));}deps.audit({operatorId:operator.id,action:'commercial',outcome:'allowed'});return send(200,commercialPage(view,offset,now,customers.filter(c=>mayPrepareCommercialRequest(operator!,c.id)).map(c=>c.id),mayPrepareCatalog(operator),!!saved));}
    catch{deps.audit({operatorId:operator.id,action:'commercial',outcome:'failed'});return send(503,commercialPage(null));}
   }
   if(req.url==='/security')return send(200,securityPage(operator,proxy?sessions.count(operator):null,operator.mfaGeneration?deps.mfa?.status(operator.id,operator.mfaGeneration):undefined,!!(proxy&&deps.passwords&&operator.passwordManagement)));
   if(renewalReviewPath){
    if(req.method!=='POST')return send(405,page('Read only','<h1>Submit renewal review from the inbox</h1>'));
    const [_,id,requestId]=renewalReviewPath;
    const c=canInspectCustomer(operator,id)&&Object.hasOwn(operator.requesterActors??{},id)?deps.list().find(x=>x.id===id):undefined;
    if(!c||c.profile!=='full'||!deps.renewals)return send(404,page('Unavailable','<h1>Protected renewal review unavailable</h1>'));
    if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;
    try{
     const form=await readDraftForm(req,512);
     if([...form.keys()].join(',')!=='review'||form.get('review')!=='yes')throw Error('Exact review request required');
     const entries=await deps.renewals(c),record=entries?.find(r=>r.id===requestId);
     if(!record||record.status!=='pending')throw Error('Pending renewal not observed');
     const snapshot=await deps.inspect(c);
     const draft=createCustomerRenewalDraft(c,operator,snapshot,record);
     const receipt=deps.ledger.submit(draft);
     deps.audit({operatorId:operator.id,action:'draft',customerId:id,outcome:'allowed'});return redirect('/customer/'+encodeURIComponent(id)+'/requests/'+receipt.id+'/review');
    }catch{deps.audit({operatorId:operator.id,action:'draft',customerId:id,outcome:'failed'});return send(409,page('Renewal review unavailable','<h1>Renewal review unavailable</h1><p>Refresh the request and verify current module dates. No license change was made.</p><a href="/renewals">Return to inbox</a>'));}
    finally{busy=false;}
   }
   const renewalInbox=/^\/renewals(?:\?offset=(0|[1-9][0-9]{0,3}))?$/.exec(req.url??'');
   if(renewalInbox){
    const scoped=deps.list().filter(c=>canInspectCustomer(operator,c.id)&&mayReadRequests(operator,c.id)),offset=Number(renewalInbox[1]??0);
    if(offset%5!==0||(offset>0&&offset>=scoped.length))return send(404,page('Not found','<h1>Renewal inbox unavailable</h1>'));
    if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;
    try{
     const entries:VendorRenewalEntry[]=[],started=Date.now();
     for(const c of scoped.slice(offset,offset+5)){
      const entry:VendorRenewalEntry={customer:c,requests:null};
      try{if(deps.renewals&&Date.now()-started<2000)entry.requests=await deps.renewals(c);else if(deps.renewals)entry.unavailable=true;}
      catch{entry.unavailable=true;deps.audit({operatorId:operator.id,action:'requests',customerId:c.id,outcome:'failed'});}
      entries.push(entry);
     }
     deps.audit({operatorId:operator.id,action:'requests',outcome:'allowed'});return send(200,customerRenewalInbox(entries,offset,scoped.length,operator));
    }finally{busy=false;}
   }
   const portfolio=/^\/(overview|licensing)(?:\?offset=(0|[1-9][0-9]{0,3}))?$/.exec(req.url??'');
   if(portfolio){
    const scoped=deps.list().filter(c=>canInspectCustomer(operator,c.id)),offset=Number(portfolio[2]??0);
    if(offset%5!==0||(offset>0&&offset>=scoped.length))return send(404,page('Not found','<h1>Portfolio page unavailable</h1>'));
    if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;
    try{const entries:PortfolioEntry[]=[],started=Date.now();for(const c of scoped.slice(offset,offset+5)){const entry:PortfolioEntry={customer:c};try{if(mayReadRequests(operator,c.id)){if(deps.renewals){entry.renewals=null;if(Date.now()-started<2000)entry.renewals=await deps.renewals(c);}entry.receipts=deps.ledger.list(c,operator).length;}}catch{deps.audit({operatorId:operator.id,action:'requests',customerId:c.id,outcome:'failed'});}try{if(Date.now()-started<2000)entry.snapshot=await deps.inspect(c);}catch{deps.audit({operatorId:operator.id,action:'inspect',customerId:c.id,outcome:'failed'});}entries.push(entry);}
     deps.audit({operatorId:operator.id,action:'overview',outcome:'allowed'});return send(200,portfolioPage(operator,entries,scoped.length,offset,portfolio[1]==='licensing'));
    }finally{busy=false;}
   }
   if(req.url==='/contracts'||req.url?.startsWith('/contracts?')){
    const query=new URL(req.url,expectedOrigin).searchParams;
    const q=query.get('q')??'',rawOffset=query.get('offset')??'0',offset=Number(rawOffset);
    if([...query.keys()].some(k=>!['q','offset'].includes(k))||['q','offset'].some(k=>query.getAll(k).length>1)||q.length>128||!/^\d{1,6}$/.test(rawOffset)||offset%100!==0)return send(400,page('Invalid search','<h1>Invalid contract search</h1>'));
    const customers=deps.list().filter(c=>canInspectCustomer(operator,c.id)),registry=deps.contracts?.()??[],receipts=deps.ledger.listForCustomers(customers,operator),byCustomer=new Map<string,RequestReceipt[]>();
    for(const r of receipts){const rows=byCustomer.get(r.draft.customerId)??[];rows.push(r);byCustomer.set(r.draft.customerId,rows);}
    const entries=customers.flatMap<ContractIndexEntry>(customer=>{const opts=contractOptions(customer,registry,byCustomer.get(customer.id)??[]);return opts.length?opts.map(reference=>({customer,reference})):[{customer,reference:null}];});
    const filter=q.trim().toLowerCase(),matches=entries.filter(({customer,reference})=>[customer.id,customer.hostname,reference?.code,reference?.label].some(v=>v?.toLowerCase().includes(filter)));
    if(offset>0&&offset>=matches.length)return send(404,page('Not found','<h1>Contract page unavailable</h1>'));
    deps.audit({operatorId:operator.id,action:'list',outcome:'allowed'});
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    return send(200,contractIndexPage(operator,matches.slice(offset,offset+100),matches.length,q,offset));
   }
   if(req.url==='/'){const customers=deps.list().filter(c=>canInspectCustomer(operator,c.id));deps.audit({operatorId:operator.id,action:'list',outcome:'allowed'});return send(200,listPage(customers,operator));}
   if(draftPath){if(draftPath[4]&&req.method!=='POST')return send(405,page('Method not allowed','<h1>Submit the licensing form to review a request</h1>'));const customer=canInspectCustomer(operator,draftPath[1])&&Object.hasOwn(operator.requesterActors??{},draftPath[1])?deps.list().find(c=>c.id===draftPath[1]):undefined;
    if(!customer||customer.profile!=='full'){deps.audit({operatorId:operator.id,action:'draft',customerId:draftPath[1],outcome:'denied'});return send(404,page('Not found','<h1>License request unavailable</h1>'));}
    if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;
    try{const snapshot=await deps.inspect(customer),registry=deps.contracts?.()??[],options=contractOptions(customer,registry,deps.ledger.list(customer,operator));if(req.method==='GET'){res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");const preset=draftPath[2]?new URLSearchParams({action:'renew',module:draftPath[2]}):draftPath[3]?new URLSearchParams({reference:draftPath[3]}):undefined;if(draftPath[3]&&!options.some(o=>o.code===draftPath[3]))return send(404,page('Not found','<h1>Contract reference unavailable</h1>'));if(draftPath[2]&&!snapshot.modules.some(m=>m.code===draftPath[2]&&!m.core&&m.allowed&&!m.requiresReview&&m.validFrom&&m.validUntil))return send(404,page('Not found','<h1>Renewal unavailable</h1>'));return send(200,draftPage(snapshot,operator,preset,false,options,!!proxy&&(deps.portal?.customerId===customer.id||!!deps.gatewayIdentity&&customer.id==='gtp')));}
      let draft,form:URLSearchParams|undefined;try{if(draftPath[2]||draftPath[3])throw new Error('Post to canonical request form');form=await readDraftForm(req);validateContractReference(form.get('reference'),customer,registry);draft=createLicenseDraft(customer,operator,snapshot,form);}catch{deps.audit({operatorId:operator.id,action:'draft',customerId:customer.id,outcome:'denied'});return send(400,draftPage(snapshot,operator,form,true,options,!!proxy&&(deps.portal?.customerId===customer.id||!!deps.gatewayIdentity&&customer.id==='gtp')));}
      const receipt=deps.ledger.submit(draft);deps.audit({operatorId:operator.id,action:'draft',customerId:customer.id,outcome:'allowed'});return draftPath[4]?redirect('/customer/'+encodeURIComponent(customer.id)+'/requests/'+receipt.id+'/review'):sendReceipt(res,receipt);
    }finally{busy=false;}}
   const review=/^\/customer\/([a-zA-Z0-9_-]{1,63})\/requests\/([a-f0-9]{64})\/review$/.exec(req.url??'');
   if(review){
    const c=canInspectCustomer(operator,review[1])&&mayReadRequests(operator,review[1])?deps.list().find(c=>c.id===review[1]):undefined;
    const receipt=c?deps.gateway?await deps.gateway.receipt(review[2],c,operator,sessions.binding(req.headers.cookie)??''):deps.ledger.get(review[2],c,operator):null;
    if(!c||!receipt){deps.audit({operatorId:operator.id,action:'review',customerId:review[1],outcome:'denied'});return send(404,page('Not found','<h1>Request unavailable</h1>'));}
    if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;
    try{const started=Date.now(),snapshot=await deps.inspect(c);let status:RequestStatus='unavailable';try{if(Date.now()-started<2000)status=(await deps.statuses(c,[receipt])).get(receipt.id)??'unavailable';}catch{deps.audit({operatorId:operator.id,action:'review',customerId:c.id,outcome:'failed'});}deps.audit({operatorId:operator.id,action:'review',customerId:c.id,outcome:'allowed'});if(proxy&&deps.portal?.customerId===c.id){
      const binding=sessions.binding(req.headers.cookie);
      let result:import('./vendor-portal-client').PortalResult|undefined;
      if(status==='not-confirmed'&&binding&&operator.mfaGeneration&&receipt.draft.requestedBy===operator.id&&operator.requesterActors?.[c.id]===receipt.draft.manifest.actorId&&sessions.get(req.headers.cookie,deps.operators())?.id===operator.id){
       try{
        result=await deps.portal.send({action:'begin',customerId:c.id,requestId:receipt.id,ownerId:operator.id,sessionBinding:binding},receipt);
        if(result.state==='pending')res.setHeader('Refresh','4');
       }catch{deps.audit({operatorId:operator.id,action:'review',customerId:c.id,outcome:'failed'});}
      }
      return send(200,portalReviewPage(snapshot,operator,receipt,status,result));
     }
     let reviewed:OwnerTransactionReview|null=null;try{if(proxy&&status==='not-confirmed'&&deps.ownerReview&&receipt.draft.requestedBy===operator.id&&operator.requesterActors?.[c.id]===receipt.draft.manifest.actorId)reviewed=deps.ownerReview(c,receipt);}catch{deps.audit({operatorId:operator.id,action:'review',customerId:c.id,outcome:'failed'});}return send(200,receiptReviewPage(snapshot,operator,receipt,status,!!(proxy&&deps.approvalHandoff),reviewed,!!(proxy&&deps.ownerBrokerEnabled)));}finally{busy=false;}
   }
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
