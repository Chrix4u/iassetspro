/** Private sandbox checkout transport. No customer or admin route calls this
 * until approved configuration, payment journal and worker are commissioned. */
import { createHash,randomUUID } from 'node:crypto';
import { closeSync,constants,fsyncSync,fstatSync,linkSync,lstatSync,openSync,readFileSync,realpathSync,unlinkSync,writeFileSync } from 'node:fs';
import { isAbsolute,join } from 'node:path';
import { verifyRenewalPaymentQuote,renewalPaymentQuoteSigningBytes,assertExactCheckoutReservation,type CheckoutReservation } from './vendor-renewal-payment';

type Quote=ReturnType<typeof verifyRenewalPaymentQuote>;
type Claim={requestId:string;reference:string;quoteDigest:string;emailDigest:string;customerId:string;environment:'test'};
type Ready={status:'checkout_ready';reference:string;url:string};
type Unconfirmed={status:'checkout_unconfirmed';reference:string};
const sha=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
const uuid=(x:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
function safeCheckoutUrl(raw:unknown):raw is string{
 if(typeof raw!=='string'||raw.length>512)return false;
 try{const u=new URL(raw);return u.origin==='https://checkout.paystack.com'&&!u.username&&!u.password&&!u.hash&&!u.search&&/^\/[A-Za-z0-9_-]{1,256}$/.test(u.pathname)&&u.href===raw;}
 catch{return false;}
}
export function createRenewalCheckoutRegister(root:string,uid:number){
 function check(){
  const s=lstatSync(root);
  if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o7777)!==0o700)throw Error('Private checkout register required');
 }
 const filename=(id:string,kind:'claim'|'ready'|'fulfillment'|'fulfilled')=>{if(!uuid(id))throw Error('Exact checkout request required');return join(root,id+'.'+kind+'.json');};
 function read(path:string):unknown|null{
  check();let fd:number;
  try{fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
  try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==uid||s.nlink!==1||(s.mode&0o7777)!==0o600||s.size<1||s.size>8192)throw Error('Invalid private checkout record');return JSON.parse(readFileSync(fd,'utf8'));}
  finally{closeSync(fd);}
 }
 function writeOnce(path:string,value:unknown){
  check();
  const data=JSON.stringify(value);if(Buffer.byteLength(data)>8192)throw Error('Checkout record too large');
  const tmp=join(root,'.pending-'+randomUUID()),fd=openSync(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}
   try{linkSync(tmp,path);}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')return false;throw e;}
   const dir=openSync(root,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(dir);}finally{closeSync(dir);}
   return true;
  }finally{unlinkSync(tmp);}
 }
 check();
 function verifyClaim(c:Claim){if(!uuid(c.requestId)||c.reference!=='renewal-'+c.requestId||! /^[a-f0-9]{64}$/.test(c.quoteDigest)||! /^[a-f0-9]{64}$/.test(c.emailDigest)||c.environment!=='test')throw Error('Invalid checkout claim');}
 function assertClaim(c:Claim){verifyClaim(c);if(JSON.stringify(read(filename(c.requestId,'claim')))!==JSON.stringify(c))throw Error('Checkout claim differs from exact pending request');}
 function result(c:Claim):Ready|null{
  assertClaim(c);const raw=read(filename(c.requestId,'ready'));
  if(raw===null)return null;
  const x=raw as Record<string,unknown>;
  if(!x||Object.keys(x).sort().join(',')!=='quoteDigest,reference,url'||x.quoteDigest!==c.quoteDigest||x.reference!==c.reference||!safeCheckoutUrl(x.url))throw Error('Checkout result mismatch');
  return {status:'checkout_ready',reference:c.reference,url:x.url};
 }
 function forQuote(q:Quote){
  const c=read(filename(q.requestId,'claim')) as Claim|null;
  if(!c||Object.keys(c).sort().join(',')!=='customerId,emailDigest,environment,quoteDigest,reference,requestId'||c.requestId!==q.requestId||c.customerId!==q.customerId||c.environment!==q.environment||c.quoteDigest!==sha(renewalPaymentQuoteSigningBytes(q)))throw Error('Exact initialized checkout required');
  assertClaim(c);
  if(!result(c))throw Error('Verified checkout URL not recorded');
  return c;
 }
 function verifyFingerprint(v:string){if(!/^[a-f0-9]{64}$/.test(v))throw Error('Invalid protected fulfillment fingerprint');}
 const fulfillment=(q:Quote)=>{
  const c=forQuote(q),raw=read(filename(q.requestId,'fulfillment')) as {reference:string;quoteDigest:string;fingerprint:string}|null;
  if(raw===null)return null;
  if(Object.keys(raw).sort().join(',')!=='fingerprint,quoteDigest,reference'||raw.reference!==q.reference||raw.quoteDigest!==c.quoteDigest)throw Error('Fulfillment claim mismatch');
  verifyFingerprint(raw.fingerprint);
  const done=read(filename(q.requestId,'fulfilled'));
  if(done!==null&&JSON.stringify(done)!==JSON.stringify(raw))throw Error('Fulfillment completion mismatch');
  return {...raw,done:done!==null};
 };
 return {
  claim(c:Claim){verifyClaim(c);const reserved=writeOnce(filename(c.requestId,'claim'),c);assertClaim(c);return reserved;},
  result,
  assertReadyForQuote:forQuote,
  fulfillment,
  claimFulfillment(q:Quote,fingerprint:string){const c=forQuote(q);verifyFingerprint(fingerprint);return writeOnce(filename(q.requestId,'fulfillment'),{reference:q.reference,quoteDigest:c.quoteDigest,fingerprint});},
  markFulfilled(q:Quote,fingerprint:string){const prior=fulfillment(q);if(!prior||prior.fingerprint!==fingerprint)throw Error('Exact fulfillment claim required');const record={reference:prior.reference,quoteDigest:prior.quoteDigest,fingerprint};if(!writeOnce(filename(q.requestId,'fulfilled'),record)&&!fulfillment(q)?.done)throw Error('Completion recording uncertain');},
  ready(c:Claim,url:string){assertClaim(c);if(!safeCheckoutUrl(url))throw Error('Untrusted checkout link');const record={quoteDigest:c.quoteDigest,reference:c.reference,url};if(!writeOnce(filename(c.requestId,'ready'),record)&&JSON.stringify(read(filename(c.requestId,'ready')))!==JSON.stringify(record))throw Error('Checkout result already differs');return result(c)!;}
 };
}
type Register=ReturnType<typeof createRenewalCheckoutRegister>;
function claimFor(q:Quote,email:string):Claim{
 return {requestId:q.requestId,reference:q.reference,quoteDigest:sha(renewalPaymentQuoteSigningBytes(q)),emailDigest:sha(email),customerId:q.customerId,environment:'test'};
}
async function readProviderJson(response:Response){
 if(response.status!==200||!response.body||!response.headers.get('content-type')?.toLowerCase().includes('application/json'))throw Error('Checkout response unavailable');
 const reader=response.body.getReader();let size=0;const buffers:Uint8Array[]=[];
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>65536)throw Error('Checkout response too large');buffers.push(r.value);}return JSON.parse(Buffer.concat(buffers).toString('utf8')) as Record<string,unknown>;}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function initializeRenewalCheckout(input:{envelope:unknown;policy:Parameters<typeof verifyRenewalPaymentQuote>[1];customer:Parameters<typeof verifyRenewalPaymentQuote>[2];request:Parameters<typeof verifyRenewalPaymentQuote>[3];reservation:CheckoutReservation;journal:Buffer;email:string;providerSecret:string;register:Register;transport?:typeof fetch;now?:Date}):Promise<Ready|Unconfirmed>{
 const q=verifyRenewalPaymentQuote(input.envelope,input.policy,input.customer,input.request,input.journal,input.now);
 assertExactCheckoutReservation(q,input.reservation);
 // Explicitly sandbox-only; an owner-reviewed live commissioning is separate.
 if(q.environment!=='test'||!/^sk_test_[!-~]{8,500}$/.test(input.providerSecret)||typeof input.email!=='string'||input.email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email))throw Error('Sandbox provider configuration and verified billing email required');
 const c=claimFor(q,input.email);
 if(!input.register.claim(c))return input.register.result(c)??{status:'checkout_unconfirmed',reference:q.reference};
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
 try{
  // Official Paystack initialize contract: https://paystack.com/docs/payments/accept-payments/
  const response=await (input.transport??fetch)('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:'Bearer '+input.providerSecret,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({email:input.email,amount:q.amountMinor,currency:q.currency,reference:q.reference}),redirect:'error',cache:'no-store',signal:controller.signal});
  const raw=await readProviderJson(response),data=raw.data as Record<string,unknown>|undefined;
  if(raw.status!==true||!data||data.reference!==q.reference||!safeCheckoutUrl(data.authorization_url))throw Error('Payment link could not be verified');
  return input.register.ready(c,data.authorization_url);
 }catch{return {status:'checkout_unconfirmed',reference:q.reference};}
 finally{clearTimeout(timer);}
}
