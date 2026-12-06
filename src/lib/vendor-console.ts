import { authenticateConsoleOperator, canInspectCustomer, type VendorConsoleOperator } from './vendor-console-operators';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { VendorCustomer } from './vendor-customer-registry';
import type { inspectVendorCustomer } from './vendor-customer-inspection';

type Snapshot = Awaited<ReturnType<typeof inspectVendorCustomer>>;
export type ConsoleDependencies = { host: string; operators: () => VendorConsoleOperator[]; audit: (event: {operatorId:string;action:'list'|'inspect';customerId?:string;outcome:'allowed'|'denied'|'failed'}) => void; list: () => VendorCustomer[]; inspect: (customer: VendorCustomer) => Promise<Snapshot> };
const esc = (v: unknown) => String(v ?? '—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const style=`*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#15223b;font:15px/1.55 system-ui,sans-serif}header{background:#10243f;color:white;padding:24px 5%}header strong{font-size:22px}header p{margin:4px 0;color:#c4d4e9}main{max-width:1250px;margin:auto;padding:32px 24px}a{color:#12649b;text-decoration:none}a:hover{text-decoration:underline}h1{font-size:26px;margin:0 0 12px}h2{font-size:18px}p{margin:8px 0 18px}.meta{color:#53657b}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin:20px 0}.tile,.panel{background:#fff;border:1px solid #dce4ee;border-radius:12px;padding:18px}.tile b{display:block;font-size:26px}.table{overflow:auto}table{border-collapse:collapse;width:100%;min-width:680px}th,td{text-align:left;padding:12px;border-bottom:1px solid #e3e9f0}th{font-size:12px;text-transform:uppercase;color:#53657b}td{white-space:nowrap}.yes{color:#17623c}.no{color:#7b4f18}.review{color:#a12c27;font-weight:600}footer{margin:24px 0;color:#53657b;font-size:13px}`;
function page(title:string,body:string){return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | iAssetsPro Vendor Console</title><style>${style}</style></head><body><header><strong>Lightworld · iAssetsPro</strong><p>Vendor administration / read-only operator console</p></header><main>${body}<footer>Private operator access · No license or customer records can be modified here.</footer></main></body></html>`;}
function tile(label:string,value:number){return `<div class="tile"><span class="meta">${esc(label)}</span><b>${value}</b></div>`;}
function listPage(customers:VendorCustomer[]){return page('Customer installations',`<h1>Customer installations</h1><p class="meta">Select a registered installation to inspect its current module entitlements.</p><div class="cards">${tile('Installations',customers.length)}${tile('Production',customers.filter(c=>c.environment==='production').length)}${tile('Staging',customers.filter(c=>c.environment==='staging').length)}${tile('Fixed Repairs pilot',customers.filter(c=>c.profile==='repairs-pilot').length)}</div><div class="panel table"><table><thead><tr><th>Installation</th><th>Hostname</th><th>Environment</th><th>Profile</th><th>Action</th></tr></thead><tbody>${customers.map(c=>`<tr><td><strong>${esc(c.id)}</strong></td><td>${esc(c.hostname)}</td><td>${esc(c.environment)}</td><td>${esc(c.profile)}</td><td><a href="/customer/${encodeURIComponent(c.id)}">Inspect modules</a></td></tr>`).join('') || '<tr><td colspan="5">No installations registered.</td></tr>'}</tbody></table></div>`);}
const state=(v:boolean)=>`<span class="${v?'yes':'no'}">${v?'Yes':'No'}</span>`;
const date=(v:Date|null)=>v?esc(v.toISOString()):'—';
function detailPage(s:Snapshot){const m=s.modules;return page(s.companyName,`<p><a href="/">← All installations</a></p><h1>${esc(s.companyName)}</h1><p class="meta">${esc(s.customer.hostname)} · ${esc(s.customer.environment)} · ${esc(s.customer.profile)} · Observed ${esc(s.observedAt)}</p><div class="cards">${tile('Modules',m.length)}${tile('Operational',m.filter(x=>x.operational).length)}${tile('Licensed, inactive',m.filter(x=>x.licensed&&!x.operational).length)}${tile('Review required',m.filter(x=>x.requiresReview).length)}</div><div class="panel table"><table><thead><tr><th>Module</th><th>Allowed</th><th>Vendor authorized</th><th>Company licensed</th><th>Operational</th><th>Valid until (UTC)</th><th>Review</th></tr></thead><tbody>${m.map(x=>`<tr><td>${esc(x.code)}${x.core?' · Core':''}</td><td>${state(x.allowed)}</td><td>${state(x.vendorAuthorized)}</td><td>${state(x.licensed)}</td><td>${state(x.operational)}</td><td>${date(x.validUntil)}</td><td>${x.requiresReview?'<span class="review">Required</span>':'—'}</td></tr>`).join('')}</tbody></table></div>`);}
export function createVendorConsoleHandler(deps:ConsoleDependencies){
 if(!/^127\.0\.0\.1:[0-9]+$/.test(deps.host))throw new Error('Loopback host required');
 let busy=false;
 return async(req:IncomingMessage,res:ServerResponse)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  const send=(code:number,body:string)=>{res.statusCode=code;res.end(body);};
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==deps.host||req.headers.forwarded||req.headers['x-forwarded-for']||req.headers['x-forwarded-host']||req.headers['x-forwarded-proto'])return send(403,page('Forbidden','<h1>Private connection required</h1>'));
  let operator:VendorConsoleOperator|null;
  try{operator=authenticateConsoleOperator(req.headers.authorization,deps.operators());}catch{return send(503,page('Unavailable','<h1>Operator registry unavailable</h1>'));}
  if(!operator){res.setHeader('WWW-Authenticate','Basic realm="iAssetsPro private vendor console", charset="UTF-8"');return send(401,page('Authentication required','<h1>Operator authentication required</h1>'));}
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,page('Read only','<h1>Read-only console</h1>'));}
  try{
   if(req.url==='/'){const customers=deps.list().filter(c=>canInspectCustomer(operator,c.id));deps.audit({operatorId:operator.id,action:'list',outcome:'allowed'});return send(200,listPage(customers));}
   const match=/^\/customer\/([a-zA-Z0-9_-]{1,63})$/.exec(req.url??'');
   if(!match)return send(404,page('Not found','<h1>Page not found</h1>'));
   const customer=canInspectCustomer(operator,match[1])?deps.list().find(c=>c.id===match[1]):undefined;
   if(!customer){deps.audit({operatorId:operator.id,action:'inspect',customerId:match[1],outcome:'denied'});return send(404,page('Not found','<h1>Installation not registered</h1>'));}
   if(busy)return send(503,page('Busy','<h1>Another inspection is in progress</h1><p><a href="/">Return to installations</a></p>'));
   busy=true;
   try{const html=detailPage(await deps.inspect(customer));deps.audit({operatorId:operator.id,action:'inspect',customerId:customer.id,outcome:'allowed'});return send(200,html);}catch{deps.audit({operatorId:operator.id,action:'inspect',customerId:customer.id,outcome:'failed'});throw new Error('Inspection unavailable');}finally{busy=false;}
  }catch{return send(503,page('Unavailable','<h1>Inspection unavailable</h1><p>Check the private registry and database identity with the operator.</p><p><a href="/">Return to installations</a></p>'));}
 };
}
