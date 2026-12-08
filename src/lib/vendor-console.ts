import {createOwnerSessions} from './vendor-console-session';
import {ownerLogin} from './vendor-console-login';
import {timingSafeEqual} from 'node:crypto';
import { authenticateConsoleOperator, canInspectCustomer, type VendorConsoleOperator } from './vendor-console-operators';
import { createLicenseDraft } from './vendor-license-draft';
import type { RequestStatus } from './vendor-request-status';
import type { RequestLedger, RequestReceipt } from './vendor-request-ledger';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { VendorCustomer } from './vendor-customer-registry';
import type { inspectVendorCustomer } from './vendor-customer-inspection';

type Snapshot = Awaited<ReturnType<typeof inspectVendorCustomer>>;
export type ConsoleDependencies = { host: string; httpsProxy?: {host:string; token:string}; operators: () => VendorConsoleOperator[]; audit: (event: {operatorId:string;action:'list'|'inspect'|'draft'|'requests';customerId?:string;outcome:'allowed'|'denied'|'failed'}) => void; ledger: RequestLedger; statuses: (customer:VendorCustomer,receipts:RequestReceipt[])=>Promise<Map<string,RequestStatus>>; list: () => VendorCustomer[]; inspect: (customer: VendorCustomer) => Promise<Snapshot> };
const esc = (v: unknown) => String(v ?? '—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const style=`*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#15223b;font:15px/1.55 system-ui,sans-serif}header{background:#10243f;color:white;padding:24px 5%}header strong{font-size:22px}header p{margin:4px 0;color:#c4d4e9}main{max-width:1250px;margin:auto;padding:32px 24px}a{color:#12649b;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:26px;margin:0 0 12px}h2{font-size:18px}p{margin:8px 0 18px}.meta{color:#53657b}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin:20px 0}.tile,.panel{background:#fff;border:1px solid #dce4ee;border-radius:12px;padding:18px}.tile b{display:block;font-size:26px}.table{overflow:auto}table{border-collapse:collapse;width:100%;min-width:680px}th,td{text-align:left;padding:12px;border-bottom:1px solid #e3e9f0}th{font-size:12px;text-transform:uppercase;color:#53657b}td{white-space:nowrap}.yes{color:#17623c}.no{color:#7b4f18}.review{color:#a12c27;font-weight:600}footer{margin:24px 0;color:#53657b;font-size:13px}`;
function page(title:string,body:string){return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | iAssetsPro Vendor Console</title><style>${style}</style></head><body><header><strong>Lightworld · iAssetsPro</strong><p>Vendor administration / read-only operator console</p></header><main>${body}<footer>Private operator access · No license or customer records can be modified here.</footer></main></body></html>`;}
function tile(label:string,value:number){return `<div class="tile"><span class="meta">${esc(label)}</span><b>${value}</b></div>`;}
function listPage(customers:VendorCustomer[]){return page('Customer installations',`<h1>Customer installations</h1><p class="meta">Select a registered installation to inspect its current module entitlements.</p><div class="cards">${tile('Installations',customers.length)}${tile('Production',customers.filter(c=>c.environment==='production').length)}${tile('Staging',customers.filter(c=>c.environment==='staging').length)}${tile('Fixed Repairs pilot',customers.filter(c=>c.profile==='repairs-pilot').length)}</div><div class="panel table"><table><thead><tr><th>Installation</th><th>Hostname</th><th>Environment</th><th>Profile</th><th>Action</th></tr></thead><tbody>${customers.map(c=>`<tr><td><strong>${esc(c.id)}</strong></td><td>${esc(c.hostname)}</td><td>${esc(c.environment)}</td><td>${esc(c.profile)}</td><td><a href="/customer/${encodeURIComponent(c.id)}">Inspect modules</a></td></tr>`).join('') || '<tr><td colspan="5">No installations registered.</td></tr>'}</tbody></table></div>`);}
const state=(v:boolean)=>`<span class="${v?'yes':'no'}">${v?'Yes':'No'}</span>`;
const date=(v:Date|null)=>v?esc(v.toISOString()):'—';
const mayReadRequests=(operator:VendorConsoleOperator,id:string)=>Object.hasOwn(operator.requesterActors??{},id)||operator.reviewCustomers?.includes(id)===true;
function detailPage(s:Snapshot,operator:VendorConsoleOperator){const m=s.modules;return page(s.companyName,`<p><a href="/">← All installations</a></p><h1>${esc(s.companyName)}</h1><p class="meta">${esc(s.customer.hostname)} · ${esc(s.customer.environment)} · ${esc(s.customer.profile)} · Observed ${esc(s.observedAt)}</p>${operator.requesterActors?.[s.customer.id]&&s.customer.profile==='full'?`<p><a href="/customer/${encodeURIComponent(s.customer.id)}/license-draft">Prepare license request</a></p>`:''}${mayReadRequests(operator,s.customer.id)?`<p><a href="/customer/${encodeURIComponent(s.customer.id)}/requests">License request register</a></p>`:''}<div class="cards">${tile('Modules',m.length)}${tile('Operational',m.filter(x=>x.operational).length)}${tile('Licensed, inactive',m.filter(x=>x.licensed&&!x.operational).length)}${tile('Review required',m.filter(x=>x.requiresReview).length)}</div><div class="panel table"><table><thead><tr><th>Module</th><th>Allowed</th><th>Vendor authorized</th><th>Company licensed</th><th>Operational</th><th>Valid until (UTC)</th><th>Review</th></tr></thead><tbody>${m.map(x=>`<tr><td>${esc(x.code)}${x.core?' · Core':''}</td><td>${state(x.allowed)}</td><td>${state(x.vendorAuthorized)}</td><td>${state(x.licensed)}</td><td>${state(x.operational)}</td><td>${date(x.validUntil)}</td><td>${x.requiresReview?'<span class="review">Required</span>':'—'}</td></tr>`).join('')}</tbody></table></div>`);}
function draftPage(s:Snapshot){return page('Prepare license request',`<p><a href="/customer/${encodeURIComponent(s.customer.id)}">← Module status</a></p><h1>Prepare license request</h1><p>${esc(s.companyName)} · ${esc(s.customer.environment)}</p><p class="meta">Saves an unsigned request in the private register and downloads its receipt. It does not change a license. A privileged operator must preview the actual database state and obtain signed approvals before applying.</p><form method="post" action="/customer/${encodeURIComponent(s.customer.id)}/license-draft" class="panel"><fieldset><legend>Optional modules</legend>${s.modules.filter(m=>!m.core&&m.allowed&&!m.requiresReview).map(m=>`<label style="display:block;padding:6px"><input type="checkbox" name="module" value="${esc(m.code)}"> ${esc(m.code)} · ${m.vendorAuthorized?'Authorized':'Not authorized'}</label>`).join('')}</fieldset><p><label>Action <select name="action"><option value="grant">Grant or renew</option><option value="revoke">Revoke</option></select></label></p><p><label>Contract reference <input name="reference" required maxlength="128" pattern="[A-Za-z0-9_-]+"></label></p><p><label>Valid from (UTC, grants only) <input type="datetime-local" name="validFrom"></label></p><p><label>Valid until (UTC, grants only) <input type="datetime-local" name="validUntil"></label></p><button type="submit">Save and download unsigned request</button></form>`);}
function requestsPage(customer:VendorCustomer,receipts:RequestReceipt[],statuses:Map<string,RequestStatus>,total:number){return page('License requests',`<p><a href="/customer/${encodeURIComponent(customer.id)}">← Module status</a></p><h1>License request register</h1><p class="meta">${esc(customer.hostname)} · ${esc(customer.environment)}. Showing ${receipts.length} of ${total} saved requests. Completion is checked against customer audit evidence; it does not mean the module is currently active.</p><div class="panel table"><table><thead><tr><th>Created (UTC)</th><th>Reference</th><th>Requester</th><th>Modules</th><th>Status</th><th>Receipt</th></tr></thead><tbody>${receipts.map(r=>`<tr><td>${esc(r.createdAt)}</td><td>${esc(r.draft.manifest.reference)}</td><td>${esc(r.draft.requestedBy)}</td><td>${esc(r.draft.manifest.changes.map(c=>c.code+' ('+c.action+')').join(', '))}</td><td>${esc(({completed:'Execution recorded','not-confirmed':'Execution not confirmed','review-required':'Review required',unavailable:'Status unavailable'})[statuses.get(r.id)??'unavailable'])}</td><td><a href="/customer/${encodeURIComponent(customer.id)}/requests/${r.id}">Download</a></td></tr>`).join('')||'<tr><td colspan="6">No requests available.</td></tr>'}</tbody></table></div>`);}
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
  const send=(code:number,body:string)=>{if(webOperator&&body.includes('</header>')){res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");body=body.replace('</header>',`<form method="post" action="/logout" style="display:flex;align-items:center;gap:12px;margin-top:12px;font-size:13px"><span>${esc(webOperator.id)}</span><button type="submit" style="border:1px solid #b8ccdf;background:transparent;color:white;padding:7px 14px;border-radius:8px;cursor:pointer;font:inherit">Sign out</button></form></header>`);}res.statusCode=code;res.end(body);};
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
    try{const snapshot=await deps.inspect(customer);if(req.method==='GET'){res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");return send(200,draftPage(snapshot));}
      let draft;try{draft=createLicenseDraft(customer,operator,snapshot,await readDraftForm(req));}catch{deps.audit({operatorId:operator.id,action:'draft',customerId:customer.id,outcome:'denied'});return send(400,page('Invalid request','<h1>Review the selected modules, contract reference and dates</h1>'));}
      const receipt=deps.ledger.submit(draft);deps.audit({operatorId:operator.id,action:'draft',customerId:customer.id,outcome:'allowed'});return sendReceipt(res,receipt);
    }finally{busy=false;}}
   const requests=/^\/customer\/([a-zA-Z0-9_-]{1,63})\/requests(?:\/([a-f0-9]{64}))?$/.exec(req.url??'');
   if(requests){const customer=canInspectCustomer(operator,requests[1])&&mayReadRequests(operator,requests[1])?deps.list().find(c=>c.id===requests[1]):undefined;
    if(!customer){deps.audit({operatorId:operator.id,action:'requests',customerId:requests[1],outcome:'denied'});return send(404,page('Not found','<h1>Request register unavailable</h1>'));}
    if(requests[2]){const receipt=deps.ledger.get(requests[2],customer,operator);if(!receipt){deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'denied'});return send(404,page('Not found','<h1>Request unavailable</h1>'));}deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'allowed'});return sendReceipt(res,receipt);}
    const all=deps.ledger.list(customer,operator),receipts=all.slice(0,100);if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1>'));busy=true;try{let statuses:Map<string,RequestStatus>;try{statuses=await deps.statuses(customer,receipts);}catch{statuses=new Map(receipts.map(r=>[r.id,'unavailable']));deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'failed'});}deps.audit({operatorId:operator.id,action:'requests',customerId:customer.id,outcome:'allowed'});return send(200,requestsPage(customer,receipts,statuses,all.length));}finally{busy=false;}}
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
