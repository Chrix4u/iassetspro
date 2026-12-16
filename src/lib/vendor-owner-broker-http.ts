/** Separate HTTPS origin; never trust a console cookie or browser-supplied scope. */
import {createHash,randomBytes,timingSafeEqual,type KeyObject} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {brokerCredentialRevision,createOwnerAuthorizationBroker} from './vendor-owner-broker';
import {verifyOwnerPassword} from './vendor-owner-password-store';
import type {OwnerMfaStore} from './vendor-owner-mfa-store';
import type {OwnerChallengeStore} from './vendor-owner-challenges';
import type {VendorConsoleOperator} from './vendor-console-operators';
import type {OwnerAuthorizationPolicy} from './vendor-owner-authorization';
import type {VendorCustomer} from './vendor-customer-registry';
import type {InspectionEndpoint} from './vendor-inspection-target';
export const ownerBrokerHost='iassetsproauth.lightworldtech.com';
const origin='https://'+ownerBrokerHost,cookieName='__Host-iassetspro_broker';
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const page=(title:string,body:string)=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · iAssetsPro</title><style>body{font:16px system-ui;background:#eef2f6;color:#17283c;margin:0}main{max-width:860px;margin:5vh auto;padding:28px;background:white;border-radius:16px;box-shadow:0 8px 32px #182c4614}label{display:block;margin:12px 0}input:not([type=checkbox]){display:block;padding:10px;width:100%;box-sizing:border-box;border:1px solid #bac6d4;border-radius:8px}button{padding:12px 20px;color:white;background:#174b75;border:0;border-radius:8px;font:inherit}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:10px;border-bottom:1px solid #dae2eb}.scroll{overflow:auto}code{overflow-wrap:anywhere}small{color:#516174}</style><main><small>Lightworld · iAssetsPro / Independent owner authorization</small><h1>${esc(title)}</h1>${body}</main></html>`;
type Session={ownerId:string;binding:string;credentialRevision:string;authentication:'login';expiresAt:string};
type Target={customer:VendorCustomer;target:InspectionEndpoint;receipt:unknown;review:unknown};
type Deps={proxyToken:string;operator:()=>VendorConsoleOperator;policy:()=>OwnerAuthorizationPolicy;mfa:Pick<OwnerMfaStore,'status'|'verify'>;challenges:OwnerChallengeStore;signingKey:KeyObject;load:(customerId:string,requestId:string)=>Target;deliver:(data:{receipt:unknown;review:unknown;envelope:unknown},requestId:string)=>void;audit:(event:{action:'login'|'begin'|'confirm'|'logout';outcome:'allowed'|'denied'|'failed';requestId?:string})=>void;now?:()=>Date};
async function form(req:IncomingMessage){
 if(req.headers.origin!==origin||req.headers['content-type']!=='application/x-www-form-urlencoded')throw new Error('Same-origin form required');
 let size=0;const parts:Buffer[]=[];for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>8192)throw new Error('Form too large');parts.push(b);}
 const p=new URLSearchParams(Buffer.concat(parts).toString('utf8'));
 const action=p.get('action');const keys=action==='login'?['action','username','password','factor']:action==='confirm'?['action','challengeId','expiresAt','reviewFingerprint','password','factor','confirmed']:action==='logout'?['action']:[];
 if(!keys.length||[...p.keys()].some(k=>!keys.includes(k))||keys.some(k=>p.getAll(k).length!==1))throw new Error('Invalid form');
 return Object.fromEntries(p.entries());
}
export function createOwnerBrokerHandler(deps:Deps){
 if(!sha(deps.proxyToken))throw new Error('Trusted broker HTTPS proxy required');
 const now=deps.now??(()=>new Date()),sessions=new Map<string,Session>();
 let loginSlot=0,attempts=0;
 const getKey=(req:IncomingMessage)=>{const c=(req.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(cookieName+'='));const v=c.length===1?c[0].slice(cookieName.length+1):'';return sha(v)?hash(v):null;};
 const getSession=(req:IncomingMessage)=>{const k=getKey(req),s=k?sessions.get(k):undefined;if(!s)return null;const o=deps.operator();if(Date.parse(s.expiresAt)<=now().getTime()||s.ownerId!==o.id||s.credentialRevision!==brokerCredentialRevision(o)||deps.policy().credentialRevision!==s.credentialRevision||deps.mfa.status(o.id,o.mfaGeneration!).status!=='active'){sessions.delete(k!);return null;}return s;};
 const cookie=(v:string,n:number)=>cookieName+'='+v+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+n;
 return async(req:IncomingMessage,res:ServerResponse)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');res.setHeader('X-Content-Type-Options','nosniff');
  const send=(status:number,title:string,html:string)=>{res.statusCode=status;res.end(page(title,html));};
  const routePath=(req.url??'').split('?',1)[0];
  const route=/^\/customer\/([A-Za-z0-9_-]{1,63})\/requests\/([a-f0-9]{64})$/.exec(routePath);
  const login=()=>send(200,'Verify owner identity',`<p>Sign in to the independently commissioned authorization service. This is not the ordinary portal session.</p><form method="post"><label>Owner ID<input name="username" required autocomplete="username" maxlength="63"></label><label>Password<input type="password" name="password" required autocomplete="current-password" maxlength="128"></label><label>Authenticator code<input name="factor" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"></label><input type="hidden" name="action" value="login"><button>Verify identity</button></form>`);
  const proxy=req.headers['x-iassetspro-broker-proxy'];
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==ownerBrokerHost||!sha(proxy)||!timingSafeEqual(Buffer.from(proxy),Buffer.from(deps.proxyToken))||req.headers.forwarded||req.headers['x-forwarded-for']||req.headers['x-forwarded-host']||req.headers['x-forwarded-proto'])return send(403,'Access denied','<p>Trusted HTTPS connection required.</p>');
  if(!route||!['GET','POST'].includes(req.method??''))return send(404,'Request not found','<p>Open a current protected transaction from the Super Admin portal.</p>');
  const [,customerId,requestId]=route;
  try{
   if(req.method==='GET'){
    const session=getSession(req);if(!session)return login();
    const target=deps.load(customerId,requestId);
    const broker=createOwnerAuthorizationBroker({current:()=>({policy:deps.policy(),operator:deps.operator(),session,...deps.load(customerId,requestId)}),mfa:deps.mfa,challenges:deps.challenges,signingKey:deps.signingKey,now});
    const c=broker.begin();if(c.customer.id!==target.customer.id||c.review.requestId!==requestId)throw new Error('Transaction mismatch');
    deps.audit({action:'begin',outcome:'allowed',requestId});
    return send(200,'Confirm exact licensing transaction',`<p><strong>${esc(c.customer.id)} · ${esc(c.customer.hostname)}</strong> (${esc(c.customer.environment)})</p><p>Contract: ${esc(c.reference)} · Confirmation expires: ${esc(c.expiresAt)}</p><div class="scroll"><table><thead><tr><th>Module</th><th>Current license / activation</th><th>Proposed license / activation</th><th>Validity</th></tr></thead><tbody>${c.review.modules.map(m=>`<tr><td>${esc(m.code)}</td><td>${m.currentLicensed?'Licensed':'Unlicensed'} / ${m.currentActivated?'Active':'Inactive'}</td><td>${m.nextLicensed?'Licensed':'Unlicensed'} / ${m.nextActivated?'Active':'Inactive'}</td><td>${esc(m.nextFrom)} – ${esc(m.nextUntil)}</td></tr>`).join('')}</tbody></table></div><p>Exact plan: <code>${esc(c.review.planDigest)}</code></p><p>Use a fresh authenticator code, not the code used to sign in. Wait for the next code if necessary.</p><form method="post"><input type="hidden" name="action" value="confirm"><input type="hidden" name="challengeId" value="${esc(c.challengeId)}"><input type="hidden" name="expiresAt" value="${esc(c.expiresAt)}"><input type="hidden" name="reviewFingerprint" value="${esc(c.review.reviewFingerprint)}"><label><input type="checkbox" name="confirmed" value="yes" required> I authorize exactly the reviewed licensing changes.</label><label>Current password<input type="password" name="password" required autocomplete="current-password" maxlength="128"></label><label>Fresh authenticator code<input name="factor" inputmode="numeric" pattern="[0-9]{6}" required autocomplete="one-time-code"></label><button>Authorize transaction</button></form><form method="post"><input type="hidden" name="action" value="logout"><button>Sign out</button></form>`);
   }
   const p=await form(req);
   if(p.action==='login'){
    const slot=Math.floor(now().getTime()/60000);if(slot!==loginSlot){loginSlot=slot;attempts=0;}
    if(++attempts>5)throw new Error('Sign-in limit');
    const operator=deps.operator(),policy=deps.policy(),revision=brokerCredentialRevision(operator);
    if(p.username!==operator.id||operator.id!==policy.ownerId||revision!==policy.credentialRevision||!/^\d{6}$/.test(p.factor)||!verifyOwnerPassword(operator,p.password,8)||deps.mfa.status(operator.id,operator.mfaGeneration!).status!=='active'||!deps.mfa.verify(operator.id,operator.mfaGeneration!,'login',p.factor,now().getTime())){deps.audit({action:'login',outcome:'denied',requestId});return send(401,'Verification failed','<p>Sign-in verification failed. Reopen the protected transaction and try again.</p>');}
    const current=deps.operator();if(brokerCredentialRevision(current)!==revision||deps.policy().credentialRevision!==revision)throw new Error('Owner authority changed');
    sessions.clear();const secret=randomBytes(32).toString('hex'),binding=hash('iassetspro-broker-session-v1\n'+secret);
    sessions.set(hash(secret),{ownerId:operator.id,binding,credentialRevision:revision,authentication:'login',expiresAt:new Date(now().getTime()+600000).toISOString()});
    res.setHeader('Set-Cookie',cookie(secret,600));deps.audit({action:'login',outcome:'allowed',requestId});
    res.statusCode=303;res.setHeader('Location',routePath);return res.end();
   }
   const session=getSession(req);if(!session)throw new Error('Independent session required');
   if(p.action==='logout'){const k=getKey(req);if(k)sessions.delete(k);res.setHeader('Set-Cookie',cookie('',0));deps.audit({action:'logout',outcome:'allowed',requestId});return send(200,'Signed out','<p>Your independent authorization session has ended.</p>');}
   const current=()=>{const active=getSession(req);if(!active||active.binding!==session.binding)throw new Error('Session ended');return {policy:deps.policy(),operator:deps.operator(),session:active,...deps.load(customerId,requestId)};};
   const broker=createOwnerAuthorizationBroker({current,mfa:deps.mfa,challenges:deps.challenges,signingKey:deps.signingKey,now});
   const envelope=broker.confirm({challengeId:p.challengeId,expiresAt:p.expiresAt,reviewFingerprint:p.reviewFingerprint,password:p.password,factor:p.factor,confirmed:p.confirmed==='yes'});
   const c=current();deps.deliver({receipt:c.receipt,review:c.review,envelope},requestId);
   const k=getKey(req);if(k)sessions.delete(k);res.setHeader('Set-Cookie',cookie('',0));
   deps.audit({action:'confirm',outcome:'allowed',requestId});
   return send(200,'Authorization submitted','<p>The signed authorization was delivered for protected worker verification. Licensing is not confirmed until the customer audit records completion.</p><p><a href="https://iassetsproadmin.lightworldtech.com/customer/'+esc(customerId)+'/requests/'+esc(requestId)+'/review">Return to request status</a></p>');

  }catch{deps.audit({action:req.method==='GET'?'begin':'confirm',outcome:'failed',requestId});return send(403,'Authorization unavailable','<p>The protected transaction could not be verified. No license has been changed. Reopen a current review from the portal.</p>');}
 };
}
