import {createOwnerProfileStore} from '../vendor-owner-profile';
import {createCommercialRequestRegister} from '../vendor-commercial-requests';
// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash,createHmac,randomBytes,generateKeyPairSync,sign } from 'node:crypto';
import { mkdtempSync, rmSync,writeFileSync,mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequestLedger } from '../vendor-request-ledger';
import { parseConsoleOperators } from '../vendor-console-operators';
import type { AddressInfo } from 'node:net';
import { createVendorConsoleHandler, type ConsoleDependencies } from '../vendor-console';
import type { VendorCustomer } from '../vendor-customer-registry';
import {createApprovalHandoffStore} from '../vendor-approval-handoff';
import {createExecutionQueue} from '../vendor-execution-queue';
import {approvalSigningBytes,parseApprovalAuthorities} from '../vendor-license-approval';
import {prepareOwnerMfaEnrollment,createOwnerMfaStore} from '../vendor-owner-mfa-store';
function fixtureOtp(secret:string,now:number){let bits=0,n=0;const bytes:number[]=[];for(const ch of secret){n=(n<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);bits+=5;if(bits>=8){bits-=8;bytes.push((n>>>bits)&255);}}const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));const h=createHmac('sha1',Buffer.from(bytes)).update(counter).digest();return String((h.readUInt32BE(h[h.length-1]&15)&0x7fffffff)%1000000).padStart(6,'0');}
const customer:VendorCustomer={id:'pilot',companyId:'company-1',database:'pilot_db',hostname:'pilot.example.test',environment:'staging',profile:'full'};
const token='a'.repeat(64), auth='Basic '+Buffer.from('vendor:'+token).toString('base64');
const snapshot={customer,companyName:'<script>unsafe</script>',observedAt:'2026-12-06T12:00:00Z',modules:[{code:'repairs',core:false,allowed:true,vendorAuthorized:true,licensed:true,operational:true,requiresReview:false,validFrom:null,validUntil:null}]};
const other={...customer,id:'other',hostname:'other.example.test',database:'other_db'};
const inspect=vi.fn<ConsoleDependencies['inspect']>();const list=vi.fn(()=>[customer,other]);
const secondToken='b'.repeat(64),secondAuth='Basic '+Buffer.from('reviewer:'+secondToken).toString('base64');
const records=parseConsoleOperators({version:1,operators:[{id:'vendor',tokenHash:createHash('sha256').update(token).digest('hex'),customers:['pilot'],requesterActors:{pilot:'fixture-actor'}},{id:'reviewer',tokenHash:createHash('sha256').update(secondToken).digest('hex'),customers:'all'}]});
const operators=vi.fn(()=>records);const audit=vi.fn();const statuses=vi.fn<ConsoleDependencies['statuses']>();
const directory=mkdtempSync(join(tmpdir(),'vendor-console-fixture-'));const ledger=createRequestLedger(directory,process.getuid!());
let host:string, handler:(req:IncomingMessage,res:ServerResponse)=>Promise<void>;
const server=createServer((req,res)=>void handler(req,res));
function call(path='/',headers:Record<string,string>={},method='GET',data?:string){return new Promise<{status:number|undefined;headers:IncomingMessage['headers'];body:string}>((resolve,reject)=>{const req=request('http://'+host+path,{headers,method},res=>{let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});req.on('error',reject);req.end(data);});}
beforeAll(async()=>{await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));host='127.0.0.1:'+(server.address() as AddressInfo).port;handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});});
afterAll(async()=>{await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));rmSync(directory,{recursive:true,force:true});});
beforeEach(()=>{vi.clearAllMocks();operators.mockReturnValue(records);inspect.mockResolvedValue(snapshot);statuses.mockResolvedValue(new Map());});
describe('private vendor browser console HTTP boundary',()=>{
 it('requires loopback host and valid scoped registry',()=>{expect(()=>createVendorConsoleHandler({host:'example.test',operators,audit,list,inspect,ledger,statuses})).toThrow();expect(()=>parseConsoleOperators({version:1,operators:[{id:'vendor',tokenHash:'short',customers:['pilot']}]})).toThrow();expect(()=>parseConsoleOperators({version:1,operators:[records[0],{...records[0],id:'another'}]})).toThrow();});
 it('rejects anonymous and invalid credentials without listing or inspecting',async()=>{for(const headers of ([{},{authorization:'Basic invalid'}] as Record<string,string>[])){const r=await call('/',headers);expect(r.status).toBe(401);expect(r.headers['www-authenticate']).toContain('Basic');}expect(list).not.toHaveBeenCalled();expect(inspect).not.toHaveBeenCalled();});
 it('rejects proxy headers and foreign Host before authentication',async()=>{for(const headers of ([{host:'example.test',authorization:auth},{'x-forwarded-for':'127.0.0.1',authorization:auth}] as Record<string,string>[]))expect((await call('/',headers)).status).toBe(403);expect(list).not.toHaveBeenCalled();});
 it('serves a private responsive inventory without connection secrets',async()=>{const r=await call('/',{authorization:auth});expect(r.status).toBe(200);expect(r.body).toContain('pilot.example.test');expect(r.body).toContain('/customer/pilot');expect(r.body).not.toContain('pilot_db');expect(r.body).not.toContain('other.example.test');expect(audit).toHaveBeenCalledWith({operatorId:'vendor',action:'list',outcome:'allowed'});expect(r.headers['cache-control']).toBe('private, no-store');expect(r.headers['content-security-policy']).toContain("default-src 'none'");expect(inspect).not.toHaveBeenCalled();});
 it('inspects only a registered target and escapes database strings',async()=>{const r=await call('/customer/pilot',{authorization:auth});expect(r.status).toBe(200);expect(r.body).toContain('&lt;script&gt;unsafe&lt;/script&gt;');expect(r.body).not.toContain('<script>');expect(r.body).toContain('repairs');expect(inspect).toHaveBeenCalledExactlyOnceWith(customer);expect((await call('/customer/unknown',{authorization:auth})).status).toBe(404);expect(inspect).toHaveBeenCalledTimes(1);});
 it('rejects cross-customer direct access and applies credential revocation on the next request',async()=>{expect((await call('/customer/other',{authorization:auth})).status).toBe(404);expect(inspect).not.toHaveBeenCalled();expect(audit).toHaveBeenCalledWith({operatorId:'vendor',action:'inspect',customerId:'other',outcome:'denied'});operators.mockReturnValueOnce([records[1]]);expect((await call('/',{authorization:auth})).status).toBe(401);expect(inspect).not.toHaveBeenCalled();});
 it('recognizes separate all-customer operator and rejects swapped credentials',async()=>{const r=await call('/',{authorization:secondAuth});expect(r.status).toBe(200);expect(r.body).toContain('other.example.test');expect(audit).toHaveBeenCalledWith({operatorId:'reviewer',action:'list',outcome:'allowed'});expect((await call('/',{authorization:'Basic '+Buffer.from('reviewer:'+token).toString('base64')})).status).toBe(401);});
 it('rejects all mutations and hides backend failure details',async()=>{expect((await call('/customer/pilot',{authorization:auth},'POST')).status).toBe(405);expect(inspect).not.toHaveBeenCalled();inspect.mockRejectedValueOnce(new Error('postgres://private-credential'));const r=await call('/customer/pilot',{authorization:auth});expect(r.status).toBe(503);expect(r.body).not.toContain('private-credential');});
 it('renders a scoped request form and downloads a validated unsigned draft only',async()=>{const path='/customer/pilot/license-draft';const form=await call(path,{authorization:auth});expect(form.status).toBe(200);expect(form.body).toContain('Save and download unsigned request');expect(form.body).toContain('module-search');expect(form.body).toContain('selected-count');expect(form.body).toContain('Request preparation, not immediate activation');expect(form.headers['content-security-policy']).toContain("script-src 'nonce-");expect(form.headers['content-security-policy']).toContain("form-action 'self'");const body='module=repairs&action=revoke&reference=contract-fixture';const headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};const result=await call(path,headers,'POST',body);expect(result.status).toBe(200);expect(result.headers['content-disposition']).toContain('attachment');const receipt=JSON.parse(result.body);expect(receipt.status).toBe('unsigned');expect(receipt.draft).toEqual({draftOnly:true,customerId:'pilot',environment:'staging',requestedBy:'vendor',manifest:{database:'pilot_db',companyId:'company-1',actorId:'fixture-actor',reference:'contract-fixture',changes:[{code:'repairs',action:'revoke'}]}});expect(audit).toHaveBeenCalledWith({operatorId:'vendor',action:'draft',customerId:'pilot',outcome:'allowed'});expect(JSON.parse((await call(path,headers,'POST',body)).body)).toEqual(receipt);const register=await call('/customer/pilot/requests',{authorization:auth});expect(register.status).toBe(200);expect(register.body).toContain('contract-fixture');expect(register.body).toContain('Status unavailable');statuses.mockResolvedValueOnce(new Map([[receipt.id,'completed']]));expect((await call('/customer/pilot/requests',{authorization:auth})).body).toContain('Execution recorded');statuses.mockRejectedValueOnce(new Error('private error'));const unavailable=await call('/customer/pilot/requests',{authorization:auth});expect(unavailable.body).toContain('Status unavailable');expect(unavailable.body).not.toContain('private error');expect((await call('/customer/pilot/requests',{authorization:secondAuth})).status).toBe(404);expect((await call('/customer/other/requests/'+receipt.id,{authorization:auth})).status).toBe(404);expect(JSON.parse((await call('/customer/pilot/requests/'+receipt.id,{authorization:auth})).body)).toEqual(receipt);operators.mockReturnValueOnce([records[0],{...records[1],reviewCustomers:['pilot']}]);expect((await call('/customer/pilot/requests',{authorization:secondAuth})).body).toContain('contract-fixture');});
 it('saves and redirects to an in-portal review without requiring a download or applying licenses',async()=>{
  const path='/customer/pilot/license-draft',headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};
  const page=await call(path,{authorization:auth});expect(page.body).toContain('Save and review in portal');expect(page.body).toContain('action="'+path+'?review=1"');
  const body='module=repairs&action=revoke&reference=browser-review-fixture';
  expect((await call(path+'?review=1',headers)).status).toBe(405);
  expect((await call(path+'?review=1',{...headers,origin:'https://foreign.example'},'POST',body)).status).toBe(403);
  expect((await call(path+'?review=1',{...headers,authorization:secondAuth},'POST',body)).status).toBe(404);
  const saved=await call(path+'?review=1',headers,'POST',body);
  expect(saved.status).toBe(303);expect(saved.headers['content-disposition']).toBeUndefined();expect(saved.headers.location).toMatch(/^\/customer\/pilot\/requests\/[a-f0-9]{64}\/review$/);
  const receipt=JSON.parse((await call(saved.headers.location!.replace('/review',''),{authorization:auth})).body);
  expect(receipt.status).toBe('unsigned');expect(receipt.draft.manifest.reference).toBe('browser-review-fixture');
  statuses.mockResolvedValueOnce(new Map([[receipt.id,'not-confirmed']]));
  const review=await call(saved.headers.location!,{authorization:auth});expect(review.status).toBe(200);expect(review.body).toContain('Owner licensing not yet commissioned.');expect(review.body).toContain('Download receipt (optional)');expect(review.body).toContain('browser-review-fixture');
  expect((await call(path+'?review=1',headers,'POST',body)).headers.location).toBe(saved.headers.location);
 });
 it('denies cross-origin, inspector-only, foreign customer and injected draft inputs',async()=>{const path='/customer/pilot/license-draft';const headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};const body='module=repairs&action=revoke&reference=contract-fixture';expect((await call(path,{...headers,origin:'https://foreign.example'},'POST',body)).status).toBe(403);expect((await call(path,{...headers,authorization:secondAuth},'POST',body)).status).toBe(404);expect((await call('/customer/other/license-draft',headers,'POST',body)).status).toBe(404);expect(inspect).not.toHaveBeenCalled();for(const invalid of [body+'&actorId=foreign',body+'&module=core',body+'&module=repairs',body.replace('action=revoke','action=grant')])expect((await call(path,headers,'POST',invalid)).status).toBe(400);});

 it('loads scoped registered and saved references, rejects foreign contracts and validates expiry extensions',async()=>{
  const path='/customer/pilot/license-draft',headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};
  const contracts=()=>[{customerId:'pilot',code:'PILOT-CONTRACT',label:'Pilot contract'},{customerId:'other',code:'OTHER-CONTRACT',label:'Foreign contract'}];
  const dated={...snapshot,modules:snapshot.modules.map(m=>({...m,validFrom:new Date('2026-01-01T01:02:03.000Z'),validUntil:new Date('2090-01-01T00:00:00.000Z')}))};
  inspect.mockResolvedValue(dated);
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,contracts});
  try{
   const index=await call('/contracts?q=PILOT-CONTRACT',{authorization:auth});expect(index.status).toBe(200);expect(index.body).toContain('PILOT-CONTRACT');expect(index.body).not.toContain('OTHER-CONTRACT');expect(index.body).toContain('license-draft?reference=PILOT-CONTRACT');
   expect((await call('/contracts?q=OTHER-CONTRACT',{authorization:auth})).body).toContain('No matching references or clients');
   expect((await call('/contracts?q=x&q=y',{authorization:auth})).status).toBe(400);
   expect((await call(path+'?reference=OTHER-CONTRACT',{authorization:auth})).status).toBe(404);
   expect((await call(path+'?reference=PILOT-CONTRACT',{authorization:auth})).body).toContain('value="PILOT-CONTRACT"');
   const landing=await call(path+'?renew=repairs',{authorization:auth});
   expect(landing.status).toBe(200);expect(landing.body).toContain('PILOT-CONTRACT');expect(landing.body).not.toContain('OTHER-CONTRACT');expect(landing.body).toContain('value="renew" selected');
   expect((await call(path+'?renew=core',{authorization:auth})).status).toBe(404);
   const valid='module=repairs&action=renew&reference=PILOT-CONTRACT&validUntil=2091-01-01T00:00';
   expect((await call(path,headers,'POST',valid.replace('PILOT-CONTRACT','OTHER-CONTRACT'))).status).toBe(400);
   expect((await call(path,headers,'POST',valid.replace('2091','2089'))).status).toBe(400);
   const result=await call(path,headers,'POST',valid);expect(result.status).toBe(200);
   expect(JSON.parse(result.body).draft.manifest.changes[0]).toEqual({code:'repairs',action:'grant',validFrom:'2026-01-01T01:02:03.000Z',validUntil:'2091-01-01T00:00:00.000Z'});
   const fresh=await call(path,{authorization:auth});expect(fresh.body).toContain('PILOT-CONTRACT');expect(fresh.body).not.toContain('OTHER-CONTRACT');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
 it('serves a modern HTTPS sign-in page without Basic challenges, then authenticates a scoped session',async()=>{
  const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)};
  handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses});
  try{const headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token};
   expect((await call('/',{authorization:auth})).status).toBe(403);
   expect((await call('/',{...headers,'x-iassetspro-console-proxy':'d'.repeat(64)})).status).toBe(403);
   expect((await call('/',{...headers,host:'foreign.example'})).status).toBe(403);
   expect((await call('/',{...headers,'x-forwarded-for':'127.0.0.1'})).status).toBe(403);
   const landing=await call('/',{...headers,authorization:auth});expect(landing.status).toBe(200);expect(landing.headers['referrer-policy']).toBe('same-origin');expect(landing.headers['www-authenticate']).toBeUndefined();expect(landing.body).toContain('Welcome back');expect(landing.body).toContain('toggle-password');expect(landing.body).not.toContain('pilot.example.test');expect(landing.headers['content-security-policy']).toContain('script-src \'nonce-');expect(list).not.toHaveBeenCalled();
   const form={...headers,'content-type':'application/x-www-form-urlencoded',origin:'https://'+proxy.host};
   expect((await call('/login',{...form,origin:'https://foreign.example'},'POST','username=vendor&password='+token)).status).toBe(403);
   const invalid=await call('/login',form,'POST','username=vendor&password=incorrect');expect(invalid.status).toBe(401);expect(invalid.headers['www-authenticate']).toBeUndefined();expect(invalid.body).toContain('Username or password is incorrect');
   const signed=await call('/login',form,'POST','username=vendor&password='+token);expect(signed.status).toBe(303);expect(signed.headers.location).toBe('/overview');const setCookie=signed.headers['set-cookie']![0];expect(setCookie).toContain('__Host-iassetspro_owner=');expect(setCookie).toContain('Secure; HttpOnly; SameSite=Strict');expect(setCookie).not.toContain(token);const session={...headers,cookie:setCookie.split(';')[0]};
   const dashboard=await call('/',session);expect(dashboard.body).toContain('Sign out');expect(dashboard.headers['referrer-policy']).toBe('same-origin');expect((await call('/customer/other',session)).status).toBe(404);expect((await call('/customer/pilot',session,'PATCH')).status).toBe(405);
   const path='/customer/pilot/license-draft',draft={...form,cookie:session.cookie},body='module=repairs&action=revoke&reference=https-fixture';
   expect((await call(path,{...draft,origin:'http://'+host},'POST',body)).status).toBe(403);
   const receipt=await call(path,draft,'POST',body);expect(receipt.status).toBe(200);expect(JSON.parse(receipt.body).status).toBe('unsigned');
   expect((await call('/logout',{...session,origin:'https://foreign.example'},'POST')).status).toBe(403);const logout=await call('/logout',{...session,origin:form.origin},'POST');expect(logout.status).toBe(303);expect(logout.headers['set-cookie']![0]).toContain('Max-Age=0');expect((await call('/',session)).body).toContain('Welcome back');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });;

 it('reviews only authorized unsigned receipts and preserves their original content',async()=>{
  const path='/customer/pilot/license-draft',headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};
  const saved=await call(path,headers,'POST','module=repairs&action=revoke&reference=review-fixture');
  expect(saved.status).toBe(200);const receipt=JSON.parse(saved.body),url='/customer/pilot/requests/'+receipt.id+'/review';
  statuses.mockResolvedValueOnce(new Map([[receipt.id,'completed']]));
  const review=await call(url,{authorization:auth});expect(review.status).toBe(200);expect(review.body).toContain('Execution recorded');expect(review.body).toContain('review-fixture');expect(review.body).toContain('not the privileged transactional preview');expect(review.body).not.toContain('pilot_db');
  expect((await call(url,{authorization:secondAuth})).status).toBe(404);
  expect((await call(url.replace('/pilot/','/other/'),{authorization:auth})).status).toBe(404);
  operators.mockReturnValueOnce([records[0],{...records[1],reviewCustomers:['pilot']}]);
  expect((await call(url,{authorization:secondAuth})).status).toBe(200);
  expect(JSON.parse((await call(url.replace('/review',''),{authorization:auth})).body)).toEqual(receipt);
  expect((await call(url,{authorization:auth},'POST')).status).toBe(405);
 });
 it('requires exact origin to revoke all owner sessions and preserves another operator session',async()=>{
  const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)};
  handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses});
  try{
   const headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token};
   const form={...headers,'content-type':'application/x-www-form-urlencoded',origin:'https://'+proxy.host};
   const sign=async(username:string,password:string)=>{const r=await call('/login',form,'POST','username='+username+'&password='+password);expect(r.status).toBe(303);return {...headers,cookie:r.headers['set-cookie']![0].split(';')[0]};};
   const a=await sign('vendor',token),b=await sign('vendor',token),otherSession=await sign('reviewer',secondToken);
   expect((await call('/security',a)).body).toContain('Sign out all sessions');
   expect((await call('/security/revoke-sessions',{...a,origin:'https://foreign.example'},'POST')).status).toBe(403);
   expect((await call('/security',b)).body).toContain('Account security');
   const revoked=await call('/security/revoke-sessions',{...a,origin:form.origin},'POST');expect(revoked.status).toBe(303);expect(revoked.headers['set-cookie']![0]).toContain('Max-Age=0');
   for(const session of [a,b])expect((await call('/security',session)).body).toContain('Welcome back');
   expect((await call('/security',otherSession)).body).toContain('Account security');
   expect(audit).toHaveBeenCalledWith({operatorId:'vendor',action:'sessions-revoked',outcome:'allowed'});
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
 it('enforces first-time MFA enrollment, durable recovery and session revocation over HTTPS',async()=>{
  const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)};
  const root=mkdtempSync(join(tmpdir(),'vendor-mfa-http-')),key=randomBytes(32),p=prepareOwnerMfaEnrollment('vendor',key);
  writeFileSync(join(root,'vendor.json'),p.stateBytes,{mode:0o600});
  const mfa=createOwnerMfaStore(root,process.getuid!(),key),enrolled={...records[0],mfaGeneration:p.generation};
  handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses,mfa});
  const headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token};
  const form={...headers,'content-type':'application/x-www-form-urlencoded',origin:'https://'+proxy.host};
  const body='username=vendor&password='+token,code=fixtureOtp(p.delivery.secret,Date.now());
  const signed=(r:Awaited<ReturnType<typeof call>>)=>({...headers,cookie:r.headers['set-cookie']![0].split(';')[0]});
  try{
   // A pre-enrollment legacy session cannot survive enabling the generation.
   const old=await call('/login',form,'POST',body);expect(old.status).toBe(303);
   operators.mockReturnValue([enrolled,records[1]]);
   expect((await call('/security',signed(old))).body).toContain('Welcome back');
   expect((await call('/mfa-enrollment',headers)).body).toContain('Set up your authenticator');
   const taggedEnrollment=await call('/mfa-enrollment?utm_source=chatgpt.com',headers);
   expect(taggedEnrollment.body).toContain('action="/mfa-enrollment"');
   expect(taggedEnrollment.body).toContain('Activate authenticator');
   expect((await call('/recover-account?utm_source=chatgpt.com',headers)).body).toContain('action="/recover-account"');
   expect((await call('/login?utm_source=chatgpt.com',headers)).body).toContain('action="/login"');
   expect((await call('/recover-account',headers)).body).toContain('Recover account access');
   for(const path of ['/login','/recover-account']){const r=await call(path,form,'POST',body+'&factor='+(path==='/login'?code:p.delivery.recoveryCodes[0]));expect(r.status).toBe(401);expect(r.headers['set-cookie']).toBeUndefined();}
   expect((await call('/mfa-enrollment',{...form,origin:'https://foreign.example'},'POST',body+'&factor='+code)).status).toBe(403);
   expect((await call('/mfa-enrollment',form,'POST',body+'&factor='+code+'&factor='+code)).status).toBe(401);
   const first=await call('/mfa-enrollment?utm_source=chatgpt.com',form,'POST',body+'&factor='+code);expect(first.status).toBe(303);expect(first.headers.location).toBe('/security');
   const session=signed(first);expect((await call('/security',session)).body).toContain('Authenticator active. 10 unused recovery codes');
   const replay=await call('/login',form,'POST',body+'&factor='+code);expect(replay.status).toBe(401);expect(replay.headers['set-cookie']).toBeUndefined();
   expect((await call('/login',form,'POST',body)).status).toBe(401);
   const other=await call('/login',form,'POST','username=reviewer&password='+secondToken);expect(other.status).toBe(303);
   const recovery=p.delivery.recoveryCodes[0];
   expect((await call('/recover-account',form,'POST','username=vendor&password='+secondToken+'&factor='+recovery)).status).toBe(401);
   const recovered=await call('/recover-account?utm_source=chatgpt.com',form,'POST',body+'&factor='+recovery);expect(recovered.status).toBe(303);expect((await call('/security',signed(recovered))).body).toContain('9 unused recovery codes');
   expect((await call('/security',session)).body).toContain('Welcome back');
   expect((await call('/security',signed(other))).body).toContain('Account security');
   expect((await call('/recover-account',form,'POST',body+'&factor='+recovery)).status).toBe(401);
   expect(JSON.stringify(audit.mock.calls)).not.toContain(recovery);expect(JSON.stringify(audit.mock.calls)).not.toContain(p.delivery.secret);
   handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,mfa});
   expect((await call('/',{authorization:auth})).status).toBe(401);
   expect((await call('/',{authorization:secondAuth})).status).toBe(200);
   handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses});
   expect((await call('/login',form,'POST',body+'&factor='+code)).status).toBe(401);
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});rmSync(root,{recursive:true,force:true});}
 });
 it('updates only the authenticated operator profile, not authority or another user',async()=>{
  const root=mkdtempSync(join(tmpdir(),'profile-http-fixture-'));
  const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)},headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token},form={...headers,origin:'https://'+proxy.host,'content-type':'application/x-www-form-urlencoded'};
  try{
   const profiles=createOwnerProfileStore(root,process.getuid!());
   handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses,profiles});
   const data=new URLSearchParams({displayName:'Fixture Operator',jobTitle:'Administrator',email:'fixture@example.test',phone:'+233 200 000 000'}).toString();
   expect((await call('/profile',form,'POST',data)).status).toBe(401);
   const signed=await call('/login',form,'POST','username=vendor&password='+token);expect(signed.status).toBe(303);
   const session={...form,cookie:signed.headers['set-cookie']![0].split(';')[0]};
   expect((await call('/profile',session)).body).toContain('Personal information');
   expect((await call('/profile',{...session,origin:'https://foreign.example'},'POST',data)).status).toBe(403);
   expect((await call('/profile',session,'POST',data+'&operatorId=reviewer')).status).toBe(400);
   const saved=await call('/profile',session,'POST',data);expect(saved.status).toBe(303);expect(saved.headers.location).toBe('/profile?saved=1');
   expect((await call('/profile?saved=1',session)).body).toContain('Profile updated.');
   expect(profiles.read('vendor').displayName).toBe('Fixture Operator');
   expect(profiles.read('reviewer').displayName).toBe('');
   expect((await call('/customer/other',session)).status).toBe(404);
   expect(JSON.stringify(audit.mock.calls)).not.toContain('fixture@example.test');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});rmSync(root,{recursive:true,force:true});}
 });
 it('accepts only a scoped signed handoff over the authenticated HTTPS form without applying a license',async()=>{
  const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)},headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token},form={...headers,origin:'https://'+proxy.host,'content-type':'application/x-www-form-urlencoded'};
  const root=mkdtempSync(join(tmpdir(),'approval-http-fixture-'));
  try{
   const queueRoot=join(root,'queue');mkdirSync(queueRoot,{mode:0o700});const executionQueue=createExecutionQueue(queueRoot,process.getuid!());
   const store=createApprovalHandoffStore(root,process.getuid!()),key1=generateKeyPairSync('ed25519'),key2=generateKeyPairSync('ed25519'),target={host:'127.0.0.1',port:5432,database:customer.database};
   const authorities=()=>parseApprovalAuthorities({version:1,authorities:[{id:'vendor',role:'requester',publicKey:key1.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{pilot:'fixture-actor'}},{id:'independent-reviewer',role:'approver',publicKey:key2.publicKey.export({format:'der',type:'spki'}).toString('base64'),customers:{pilot:'reviewer-actor'}}]});
   handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses,approvalHandoff:{store,authorities,target:()=>target},executionQueue});
   const login=await call('/login',form,'POST','username=vendor&password='+token);expect(login.status).toBe(303);
   const session={...form,cookie:login.headers['set-cookie']![0].split(';')[0]};
   const saved=await call('/customer/pilot/license-draft',session,'POST','module=repairs&action=revoke&reference=approval-handoff-fixture');expect(saved.status).toBe(200);
   const receipt=JSON.parse(saved.body),path='/customer/pilot/requests/'+receipt.id+'/approval-handoff';
   const payload={version:2,customerId:customer.id,environment:customer.environment,hostname:customer.hostname,databaseHost:target.host,databasePort:target.port,manifest:receipt.draft.manifest,requestId:receipt.id,planDigest:'a'.repeat(64),issuedAt:receipt.createdAt,expiresAt:new Date(Date.now()+60000).toISOString()};
   const bytes=approvalSigningBytes(payload),envelope={payload,signatures:[{operatorId:'vendor',signature:sign(null,bytes,key1.privateKey).toString('base64')},{operatorId:'independent-reviewer',signature:sign(null,bytes,key2.privateKey).toString('base64')}]};
   const body=(e:unknown)=>new URLSearchParams({envelope:JSON.stringify(e)}).toString();
   statuses.mockResolvedValue(new Map([[receipt.id,'not-confirmed']]));
   expect((await call(path,session)).body).toContain('Separate execution required');
   expect((await call(path,form,'POST',body(envelope))).status).toBe(401);
   expect((await call(path,{...session,origin:'https://foreign.invalid'},'POST',body(envelope))).status).toBe(403);
   expect((await call(path.replace('/pilot/','/other/'),session,'POST',body(envelope))).status).toBe(404);
   expect((await call(path,session,'POST',body({...envelope,signatures:[envelope.signatures[0]]}))).status).toBe(400);
   expect(store.list(receipt)).toEqual([]);
   const submitted=await call(path,session,'POST',body(envelope));expect(submitted.status).toBe(303);
   expect(store.list(receipt)).toHaveLength(1);
   expect((await call(path,session,'POST',body(envelope))).status).toBe(303);expect(store.list(receipt)).toHaveLength(1);
   expect((await call(path,session)).body).toContain('Handoff recorded — execution not confirmed');
   expect((await call(path,session)).body).toContain('Queue approved execution');
   const dispatch=new URLSearchParams({dispatchFingerprint:store.list(receipt)[0].fingerprint}).toString();
   expect((await call(path,{...session,origin:'https://foreign.invalid'},'POST',dispatch)).status).toBe(403);
   expect((await call(path,session,'POST','dispatchFingerprint='+'f'.repeat(64))).status).toBe(400);
   expect(executionQueue.list(receipt)).toEqual([]);
   expect((await call(path,session,'POST',dispatch)).status).toBe(303);
   expect((await call(path,session,'POST',dispatch)).status).toBe(303);
   expect(executionQueue.list(receipt)).toHaveLength(1);
   expect((await call(path,session)).body).toContain('Queued — execution not confirmed');

   statuses.mockResolvedValue(new Map([[receipt.id,'completed']]));expect((await call(path,session,'POST',body(envelope))).status).toBe(409);
   expect(JSON.stringify(audit.mock.calls)).not.toContain(envelope.signatures[0].signature);
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});rmSync(root,{recursive:true,force:true});}
 });
 it('shows a scoped measured portfolio with unavailable inspection evidence, not fake zeros',async()=>{const result=await call('/overview',{authorization:auth});expect(result.status).toBe(200);expect(result.body).toContain('License expiry watchlist');expect(result.body).toContain('pilot.example.test');expect(result.body).not.toContain('other.example.test');expect(result.body).not.toContain('pilot_db');expect(inspect).toHaveBeenCalledExactlyOnceWith(customer);inspect.mockRejectedValueOnce(new Error('private failure'));const unavailable=await call('/licensing',{authorization:auth});expect(unavailable.status).toBe(200);expect(unavailable.body).toContain('Unavailable');expect(unavailable.body).not.toContain('private failure');expect((await call('/overview?offset=5',{authorization:auth})).status).toBe(404);expect((await call('/security/revoke-sessions',{authorization:auth},'POST')).status).toBe(405);});

 it('shows scoped customer renewal inbox and rejects unapproved submissions',async()=>{
  const id='d2f99f10-c390-489d-a089-cb3195e5f211',renewals=vi.fn().mockResolvedValue([{id,months:12,items:[{moduleId:'a',code:'repairs',validFrom:'2026-01-01T00:00:00.000Z',validUntil:'2027-01-07T00:00:00.000Z'}],status:'pending',createdAt:'2027-01-01T00:00:00.000Z'}]);
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,renewals});
  try{
   expect((await call('/renewals')).status).toBe(401);
   expect((await call('/renewals',{authorization:auth},'POST')).status).toBe(405);
   const response=await call('/renewals',{authorization:auth});expect(response.status).toBe(200);expect(response.body).toContain(id);expect(response.body).toContain('Pending review');expect(response.body).toContain('2027-01-07');expect(response.body).not.toContain('other.example.test');expect(renewals).toHaveBeenCalledExactlyOnceWith(customer);
   renewals.mockResolvedValueOnce(null);expect((await call('/renewals',{authorization:auth})).body).toContain('Not commissioned');
   renewals.mockRejectedValueOnce(new Error('private password'));const failure=await call('/renewals',{authorization:auth});expect(failure.body).toContain('Unavailable');expect(failure.body).not.toContain('private password');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
 it('surfaces pending customer renewal notification on the scoped overview without pretending unavailable counts are zero',async()=>{
  const renewals=vi.fn().mockResolvedValue([{id:'d2f99f10-c390-489d-a089-cb3195e5f211',months:3,status:'pending',items:[],createdAt:'2027-01-01T00:00:00.000Z'}]);
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,renewals});
  try{
   const response=await call('/overview',{authorization:auth});expect(response.body).toContain('1 pending customer renewal request');expect(response.body).toContain('href="/renewals"');expect(renewals).toHaveBeenCalledExactlyOnceWith(customer);
   renewals.mockResolvedValueOnce(null);expect((await call('/overview',{authorization:auth})).body).toContain('Renewal counts unavailable');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
 it('prepares the exact bulk renewal receipt only from a scoped pending request and same-origin form',async()=>{
  const id='d2f99f10-c390-489d-a089-cb3195e5f212',from='2026-01-01T00:00:00.000Z',until=new Date(Date.now()+86400000*10).toISOString();
  const item={moduleId:'a',code:'repairs',validFrom:from,validUntil:until};
  const renewals=vi.fn().mockResolvedValue([{id,months:3,items:[item],status:'pending',createdAt:new Date(Date.now()-1000).toISOString()}]);
  inspect.mockResolvedValue({...snapshot,modules:[{...snapshot.modules[0],validFrom:new Date(from),validUntil:new Date(until)}]});
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,renewals});
  const path='/customer/pilot/renewal-requests/'+id+'/review',headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};
  try{
   expect((await call(path,headers)).status).toBe(405);
   expect((await call(path,{...headers,origin:'https://foreign.example'},'POST','review=yes')).status).toBe(403);
   expect((await call(path,{...headers,authorization:secondAuth},'POST','review=yes')).status).toBe(404);
   expect((await call(path,headers,'POST','review=yes&months=12')).status).toBe(409);
   const saved=await call(path,headers,'POST','review=yes');expect(saved.status).toBe(303);
   const receipt=JSON.parse((await call(saved.headers.location!.replace('/review',''),{authorization:auth})).body);
   expect(receipt.status).toBe('unsigned');expect(receipt.draft.manifest.reference).toContain('RENEWAL-'+id);expect(receipt.draft.manifest.changes).toHaveLength(1);expect(receipt.draft.manifest.changes[0]).toMatchObject({code:'repairs',action:'grant',validFrom:from});
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
 it('requires explicit commercial scope, shows scoped journal and distinguishes unavailable evidence',async()=>{
  const at='2026-01-01T00:00:00.000Z',base={at,actor:'fixture-owner'},journal=[{...base,id:'p',kind:'price',packageId:'repairs',priceId:'price1',currency:'GHS',amount:10000,modules:['repairs']},{...base,id:'s',kind:'subscription',customerId:'pilot',subscriptionId:'sub1',priceId:'price1',startsAt:at,endsAt:new Date(Date.now()+14*86400000).toISOString()},{...base,id:'i',kind:'invoice',customerId:'pilot',subscriptionId:'sub1',invoiceId:'private-invoice',dueAt:'2027-01-01T00:00:00.000Z'},{...base,id:'receipt1',kind:'payment',customerId:'pilot',invoiceId:'private-invoice',currency:'GHS',amount:2000,reference:'private-provider-reference'},{...base,id:'refund1',kind:'refund',customerId:'pilot',invoiceId:'private-invoice',currency:'GHS',amount:500,reference:'private-refund-reference',paymentReference:'private-provider-reference'}];
  const commercialJournal=vi.fn(()=>journal);
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,commercialJournal});
  try{
   expect((await call('/commercial',{authorization:auth})).status).toBe(404);expect((await call('/commercial/invoices.csv',{authorization:auth})).status).toBe(404);expect((await call('/commercial/settlements.csv',{authorization:auth})).status).toBe(404);expect((await call('/commercial/renewals.csv',{authorization:auth})).status).toBe(404);expect(commercialJournal).not.toHaveBeenCalled();
   operators.mockReturnValue([ {...records[0],commercialCustomers:['pilot']},{...records[1],commercialCustomers:['other']} ]);
   const visible=await call('/commercial',{authorization:auth});expect(visible.status).toBe(200);expect(visible.body).toContain('private-invoice');expect(visible.body).toContain('GHS 100.00');
   expect(visible.body).toContain('Receivables aging');expect(visible.body).toContain('/commercial/customer/pilot/invoice/private-invoice');
   const detail=await call('/commercial/customer/pilot/invoice/private-invoice',{authorization:auth});expect(detail.status).toBe(200);expect(detail.body).toContain('Subscription and price');expect(detail.body).toContain('Recorded settlement history');expect(detail.body).toContain('receipt1');expect(detail.body).toContain('refund1');expect(detail.body).toContain('GHS 20.00');expect(detail.body).toContain('GHS 5.00');expect(detail.body).not.toContain('private-provider-reference');expect(detail.body).toContain('GHS 100.00');expect(detail.body).not.toContain('fixture-owner');expect(detail.headers['cache-control']).toBe('private, no-store');
   const calls=commercialJournal.mock.calls.length;expect((await call('/commercial/customer/pilot/invoice/private-invoice',{authorization:secondAuth})).status).toBe(404);expect(commercialJournal.mock.calls.length).toBe(calls);
   expect((await call('/commercial/customer/pilot/invoice/missing',{authorization:auth})).status).toBe(404);expect((await call('/commercial/customer/pilot/invoice/private-invoice',{authorization:auth},'POST')).status).toBe(405);
   expect((await call('/commercial?offset=25',{authorization:auth})).status).toBe(404);expect((await call('/commercial?offset=0',{authorization:auth})).status).toBe(200);

   const other=await call('/commercial',{authorization:secondAuth});expect(other.status).toBe(200);expect(other.body).not.toContain('private-invoice');
   expect((await call('/commercial',{authorization:auth},'POST')).status).toBe(405);
   const csv=await call('/commercial/invoices.csv',{authorization:auth});expect(csv.status).toBe(200);expect(csv.headers['content-type']).toContain('text/csv');expect(csv.headers['content-disposition']).toContain('attachment');expect(csv.headers['cache-control']).toBe('private, no-store');expect(csv.body).toContain('private-invoice');expect(csv.body).toContain('operator_recorded_not_provider_verified');expect(csv.body).not.toContain('fixture-owner');
   const renewals=await call('/commercial/renewals.csv',{authorization:auth});expect(renewals.status).toBe(200);expect(renewals.headers['content-disposition']).toContain('renewal-followup.csv');expect(renewals.headers['cache-control']).toBe('private, no-store');expect(renewals.body).toContain('review_required_not_sent');expect((await call('/commercial/renewals.csv',{authorization:secondAuth})).body).not.toContain('sub1');expect((await call('/commercial/renewals.csv',{authorization:auth},'POST')).status).toBe(405);const settlement=await call('/commercial/settlements.csv',{authorization:auth});expect(settlement.status).toBe(200);expect(settlement.headers['content-disposition']).toContain('recorded-settlements.csv');expect(settlement.headers['cache-control']).toBe('private, no-store');expect(settlement.body).toContain('receipt1');expect(settlement.body).toContain('refund1');expect(settlement.body).not.toContain('private-provider-reference');expect(settlement.body).not.toContain('private-refund-reference');expect((await call('/commercial/settlements.csv',{authorization:secondAuth})).body).not.toContain('receipt1');expect((await call('/commercial/settlements.csv',{authorization:auth},'POST')).status).toBe(405);
   const deniedScope=await call('/commercial/invoices.csv',{authorization:secondAuth});expect(deniedScope.status).toBe(200);expect(deniedScope.body).not.toContain('private-invoice');expect((await call('/commercial/invoices.csv',{authorization:auth},'POST')).status).toBe(405);
   commercialJournal.mockImplementationOnce(()=>{throw new Error('private export failure');});const badExport=await call('/commercial/invoices.csv',{authorization:auth});expect(badExport.status).toBe(503);expect(badExport.headers['content-disposition']).toBeUndefined();expect(badExport.body).not.toContain('private export failure');

   commercialJournal.mockImplementationOnce(()=>{throw new Error('private journal failure');});const unavailable=await call('/commercial',{authorization:auth});expect(unavailable.status).toBe(503);expect(unavailable.body).toContain('Commercial evidence unavailable');expect(unavailable.body).not.toContain('private journal failure');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });

 it('downloads only scoped unsigned settlement drafts and leaves the journal unchanged',async()=>{
  const at='2026-01-01T00:00:00.000Z',base={at,actor:'fixture-owner'},journal=[{...base,id:'p',kind:'price',packageId:'repairs',priceId:'price1',currency:'GHS',amount:10000,modules:['repairs']},{...base,id:'s',kind:'subscription',customerId:'pilot',subscriptionId:'sub1',priceId:'price1',startsAt:at,endsAt:'2027-01-01T00:00:00.000Z'},{...base,id:'i',kind:'invoice',customerId:'pilot',subscriptionId:'sub1',invoiceId:'invoice1',dueAt:'2027-01-01T00:00:00.000Z'},{...base,id:'pay1',kind:'payment',customerId:'pilot',invoiceId:'invoice1',reference:'original-private-ref',currency:'GHS',amount:2000}];
  const snapshot=JSON.stringify(journal),commercialJournal=vi.fn(()=>journal),path='/commercial/customer/pilot/invoice/invoice1/settlement-draft';
  const form={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};
  const body='kind=payment&eventId=pay2&reference=new-ref&paymentReference=&amount=12.34&requestReference=review-1';
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,commercialJournal});
  try{
   operators.mockReturnValue([{...records[0],commercialCustomers:['pilot']},records[1]]);
   expect((await call(path,{authorization:auth})).status).toBe(404);
   expect((await call(path,form,'POST',body)).status).toBe(404);expect(commercialJournal).not.toHaveBeenCalled();
   const scoped={...records[0],commercialCustomers:['pilot'],commercialRequestCustomers:['pilot']};operators.mockReturnValue([scoped,records[1]]);
   expect((await call(path.replace('/pilot/','/other/'),form,'POST',body)).status).toBe(404);
   expect((await call(path,{...form,origin:'https://foreign.example'},'POST',body)).status).toBe(403);
   expect(commercialJournal).not.toHaveBeenCalled();
   const landing=await call(path,{authorization:auth});expect(landing.status).toBe(200);expect(landing.body).toContain('Unsigned request only');expect(landing.body).not.toContain('original-private-ref');
   expect((await call(path.replace('/settlement-draft',''),{authorization:auth})).body).toContain('Prepare settlement request');
   const result=await call(path,form,'POST',body);expect(result.status).toBe(200);expect(result.headers['content-disposition']).toContain('unsigned-settlement-request.json');
   expect(JSON.parse(result.body)).toMatchObject({draftOnly:true,status:'unsigned',requestedBy:'vendor',event:{kind:'payment',actor:'vendor',customerId:'pilot',invoiceId:'invoice1',currency:'GHS',amount:1234},observedImpact:{before:{outstandingMinor:8000},after:{outstandingMinor:6766}},providerVerificationPerformed:false});
   expect(result.body).not.toContain('original-private-ref');expect(result.body).not.toContain('reviewDigest');
   const refund=body.replace('kind=payment','kind=refund').replace('paymentReference=','paymentReference=original-private-ref');
   expect(JSON.parse((await call(path,form,'POST',refund)).body)).toMatchObject({event:{kind:'refund',amount:1234},observedImpact:{after:{outstandingMinor:9234}}});
   for(const invalid of [body+'&amount=1',body+'&actor=forged',body.replace('12.34','1.001'),body.replace('12.34','80.01'),body.replace('new-ref','original-private-ref'),refund.replace('12.34','20.01')])expect((await call(path,form,'POST',invalid)).status).toBe(400);
   expect(JSON.stringify(journal)).toBe(snapshot);
   expect(()=>parseConsoleOperators({version:1,operators:[{...scoped,commercialRequestCustomers:['other']}]})).toThrow();
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });

 it('saves and reviews unsigned commercial proposals only over scoped HTTPS sessions',async()=>{
  const root=mkdtempSync(join(tmpdir(),'iap-commercial-http-'));
  const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)};
  const journal:unknown[]=[],owner={...records[1],commercialCustomers:['pilot'],commercialRequestCustomers:['pilot'],commercialCatalog:true as const};
  operators.mockReturnValue([records[0],owner]);
  handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses,commercialJournal:()=>journal,commercialRequests:createCommercialRequestRegister(root,process.getuid!())});
  try{
   const headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token};
   const form={...headers,origin:'https://'+proxy.host,'content-type':'application/x-www-form-urlencoded'};
   const signed=await call('/login',form,'POST','username=reviewer&password='+secondToken);
   expect(signed.status).toBe(303);
   const scoped={...form,cookie:signed.headers['set-cookie']![0].split(';')[0]};
   const path='/commercial/catalog/price-draft';
   const body='eventId=event1&requestReference=review1&packageId=repairs&priceId=price1&currency=GHS&amount=150.25&modules=repairs';
   expect((await call(path,scoped)).body).toContain('Save and review unsigned request');
   expect((await call(path,{...scoped,origin:'https://foreign.example'},'POST',body)).status).toBe(403);
   const saved=await call(path,scoped,'POST',body);
   expect(saved.status).toBe(303);expect(saved.headers['content-disposition']).toBeUndefined();
   expect(saved.headers.location).toMatch(/^\/commercial\/requests\/[a-f0-9]{64}$/);
   const review=await call(saved.headers.location!,scoped);
   expect(review.status).toBe(200);expect(review.body).toContain('Observed journal unchanged');expect(review.body).toContain('review1');
   expect((await call('/commercial/requests',scoped)).body).toContain(saved.headers.location!);
   const download=await call(saved.headers.location+'/download',scoped);
   expect(JSON.parse(download.body).status).toBe('unsigned');expect(journal).toEqual([]);
   operators.mockReturnValue([records[0],{...owner,commercialCatalog:undefined}]);
   expect((await call(saved.headers.location+'/download',scoped)).headers['content-disposition']).toBeUndefined();
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});rmSync(root,{recursive:true,force:true});}
 });
 it('prepares catalog, subscription and invoice proposals under explicit scopes without recording them',async()=>{
  const at='2026-01-01T00:00:00.000Z',base={at,actor:'fixture-owner'},journal=[{...base,id:'p',kind:'price',packageId:'repairs',priceId:'price1',currency:'GHS',amount:10000,modules:['repairs']},{...base,id:'s',kind:'subscription',customerId:'pilot',subscriptionId:'sub1',priceId:'price1',startsAt:at,endsAt:'2027-01-01T00:00:00.000Z'},{...base,id:'private-p',kind:'price',packageId:'other-plan',priceId:'other-price',currency:'USD',amount:9900,modules:['assets']}];
  const before=JSON.stringify(journal),commercialJournal=vi.fn(()=>journal);
  const price='/commercial/catalog/price-draft',sub='/commercial/customer/pilot/subscription-draft',invoice='/commercial/customer/pilot/invoice-draft';
  const form={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'},ownerForm={...form,authorization:secondAuth};
  const common='eventId=event2&requestReference=review2&',priceBody=common+'packageId=repairs&priceId=price2&currency=GHS&amount=150.25&modules=repairs,work_orders';
  const subscriptionBody=common+'subscriptionId=sub2&priceId=price1&startsAt=2027-01-01&endsAt=2028-01-01',invoiceBody=common+'subscriptionId=sub1&invoiceId=i1&dueAt=2099-12-31';
  const scoped={...records[0],commercialCustomers:['pilot'],commercialRequestCustomers:['pilot']},owner={...records[1],commercialCustomers:['pilot'],commercialRequestCustomers:['pilot'],commercialCatalog:true as const};
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,commercialJournal});
  try{
   operators.mockReturnValue([scoped,owner]);
   expect((await call(price,{authorization:auth})).status).toBe(404);expect((await call(price,form,'POST',priceBody)).status).toBe(404);
   expect((await call(sub.replace('/pilot/','/other/'),form,'POST',subscriptionBody)).status).toBe(404);expect(commercialJournal).not.toHaveBeenCalled();
   const catalog=await call(price,{authorization:secondAuth});expect(catalog.status).toBe(200);expect(catalog.body).toContain('New package price version');
   const subForm=await call(sub,{authorization:auth});expect(subForm.status).toBe(200);expect(subForm.body).toContain('price1');expect(subForm.body).not.toContain('other-price');
   expect((await call(sub,{authorization:secondAuth})).body).toContain('other-price');
   expect((await call('/commercial',{authorization:auth})).body).toContain('/commercial/customer/pilot/subscription-draft');
   expect((await call('/commercial',{authorization:auth})).body).not.toContain('/commercial/catalog/price-draft');
   expect((await call('/commercial',{authorization:secondAuth})).body).toContain('/commercial/catalog/price-draft');
   expect((await call(price,{...ownerForm,origin:'https://foreign.example'},'POST',priceBody)).status).toBe(403);
   const proposed=await call(price,ownerForm,'POST',priceBody);expect(proposed.status).toBe(200);expect(JSON.parse(proposed.body)).toMatchObject({draftOnly:true,status:'unsigned',event:{kind:'price',actor:'reviewer',priceId:'price2',amount:15025,modules:['repairs','work_orders']}});
   const renewal=await call(sub,form,'POST',subscriptionBody);expect(renewal.status).toBe(200);expect(JSON.parse(renewal.body)).toMatchObject({event:{kind:'subscription',customerId:'pilot',startsAt:'2027-01-01T00:00:00.000Z',endsAt:'2028-01-01T00:00:00.000Z'},observedImpact:{subscription:{price:{amountMinor:10000}}}});
   const bill=await call(invoice,form,'POST',invoiceBody);expect(bill.status).toBe(200);expect(JSON.parse(bill.body)).toMatchObject({event:{kind:'invoice',customerId:'pilot',invoiceId:'i1'},observedImpact:{after:{invoicedMinor:10000,outstandingMinor:10000}}});
   for(const invalid of [subscriptionBody.replace('price1','other-price'),subscriptionBody.replace('2027-01-01','2026-12-01'),subscriptionBody.replace('2027-01-01','2027-02-30'),subscriptionBody+'&customerId=other'])expect((await call(sub,form,'POST',invalid)).status).toBe(400);
   expect((await call(price,ownerForm,'POST',priceBody.replace('price2','price1'))).status).toBe(400);
   expect((await call(invoice,form,'POST',invoiceBody.replace('sub1','foreign'))).status).toBe(400);
   expect(()=>parseConsoleOperators({version:1,operators:[{...scoped,commercialCatalog:true}]})).toThrow();
   expect(JSON.stringify(journal)).toBe(before);
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });

});

it('keeps owner MFA and live completion in the portal and rejects foreign or duplicate confirmation fields',async()=>{
 const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)};
 const headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token,'content-type':'application/x-www-form-urlencoded',origin:'https://'+proxy.host};
 const op={...records[0],mfaGeneration:'f'.repeat(32)};
 const send=vi.fn<NonNullable<ConsoleDependencies['portal']>['send']>();
 const mfa={verify:vi.fn(()=>true),status:()=>({status:'active',recoveryRemaining:1})} as unknown as NonNullable<ConsoleDependencies['mfa']>;
 handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators:()=>[op],audit,list,inspect,ledger,statuses,mfa,portal:{customerId:customer.id,send}});
 try{
  const login=await call('/login',headers,'POST','username=vendor&password='+token+'&factor=123456');
  const session={...headers,cookie:login.headers['set-cookie']![0].split(';')[0]};
  const path='/customer/pilot/license-draft';
  const draft=await call(path,session);
  expect(draft.body).toContain('Review changes');expect(draft.body).not.toContain('Separate privileged operation');
  const saved=await call(path+'?review=1',session,'POST','module=repairs&action=revoke&reference=portal-test');
  expect(saved.status).toBe(303);
  const review=saved.headers.location!,id=review.split('/')[4],confirm=review.replace(/review$/,'confirm');
  statuses.mockResolvedValue(new Map([[id,'not-confirmed']]));
  const challengeId='1'.repeat(64),reviewFingerprint='2'.repeat(64);
  const time=new Date().toISOString();
  send.mockResolvedValueOnce({state:'review',item:{challengeId,expiresAt:time,review:{kind:'owner_transaction_preview',requestId:id,customerId:customer.id,observedAt:time,expiresAt:time,planDigest:'a'.repeat(64),reviewFingerprint,modules:[{code:'repairs',currentLicensed:true,currentActivated:true,currentFrom:null,currentUntil:null,nextLicensed:false,nextActivated:false,nextFrom:null,nextUntil:null,companyLicense:'revoke'}]}}});
  const ui=await call(review,session);
  expect(ui.body).toContain('id="run-license-change">Run — Confirm and apply');expect(ui.body).toContain('Super Admin authenticator code');
  expect(ui.body).not.toContain('iassetsproauth.');expect(ui.body).not.toContain('<script>unsafe');
  const body=new URLSearchParams({challengeId,reviewFingerprint,factor:'654321',confirmed:'yes'}).toString();
  expect((await call(confirm,{...session,origin:'https://other.example'},'POST',body)).status).toBe(403);
  expect((await call(confirm,session,'POST',body+'&factor=654321')).status).toBe(409);
  expect(send).toHaveBeenCalledTimes(1);
  send.mockResolvedValue({state:'pending'});
  expect((await call(confirm,session,'POST',body)).headers.location).toBe(review);
  expect(send.mock.calls[1][0].sessionBinding).toEqual(send.mock.calls[0][0].sessionBinding);
  const pending=await call(review,session);expect(pending.headers.refresh).toBe('4');expect(pending.body).not.toContain('License change recorded');expect(pending.body).not.toContain('id="run-license-change"');
  statuses.mockResolvedValue(new Map([[id,'completed']]));
  expect((await call(review,session)).body).toContain('License change recorded');
  expect((await call(confirm,session,'POST',body)).status).toBe(409);
  expect(JSON.stringify(audit.mock.calls)).not.toContain('654321');
 }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
});

it('keeps credentials and confirmation at the gateway, verifies the signed view request, and revokes on a policy change',async()=>{
 const {createPortalGateway}=await import('../vendor-portal-gateway');
 const {createOwnerGatewayProofVerifier}=await import('../vendor-owner-gateway-proof');
 const key=generateKeyPairSync('ed25519');
 const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)};
 const transport={host:proxy.host,token:'b'.repeat(64)};
 const op={...records[0],mfaGeneration:'f'.repeat(32)};
 const policy={key:generateKeyPairSync('ed25519').publicKey,ownerId:op.id,brokerId:'fixture',credentialRevision:'e'.repeat(64),revision:'f'.repeat(64),customers:{pilot:'fixture-actor'}};
 const renewalCount=vi.fn().mockResolvedValue(1);
 const downstream=createVendorConsoleHandler({host,httpsProxy:transport,gatewayIdentity:createOwnerGatewayProofVerifier(key.publicKey),operators:()=>records,audit,list,inspect,ledger,statuses,renewalCount});
 const seen:IncomingMessage[]=[];
 const view=createServer((req,res)=>{seen.push(req);void downstream(req,res);});
 await new Promise<void>(resolve=>view.listen(0,'127.0.0.1',resolve));
 const gateway=createPortalGateway(key.privateKey,()=>policy,{port:(view.address() as AddressInfo).port,proxyToken:transport.token});
 const mfa={verify:vi.fn(()=>true),status:()=>({status:'active',recoveryRemaining:1})} as unknown as NonNullable<ConsoleDependencies['mfa']>;
 const send=vi.fn<NonNullable<ConsoleDependencies['portal']>['send']>().mockResolvedValue({state:'pending'});
 handler=createVendorConsoleHandler({gateway,host,httpsProxy:proxy,operators:()=>[op],audit,list,inspect,ledger,statuses,mfa,portal:{customerId:customer.id,send}});
 const headers={host:proxy.host,'x-iassetspro-console-proxy':proxy.token,'content-type':'application/x-www-form-urlencoded',origin:'https://'+proxy.host};
 try{
  const login=await call('/login',headers,'POST','username=vendor&password='+token+'&factor=123456');
  expect(seen).toHaveLength(0);
  const session={...headers,cookie:login.headers['set-cookie']![0].split(';')[0],'x-iassetspro-owner-proof':'forged'};
  const loaded=await call('/customer/pilot/license-draft',session);
  expect(loaded.status).toBe(200);expect(loaded.headers['content-security-policy']).toContain('sha256-');
  const {renewalNotificationEnhancement}=await import('../vendor-console-views');
  expect(loaded.headers['content-security-policy']).toContain("'sha256-"+createHash('sha256').update(renewalNotificationEnhancement).digest('base64')+"'");expect(loaded.headers['content-security-policy']).toContain("connect-src 'self'");
  const notification=await call('/notifications/renewals',session);expect(notification.status).toBe(200);expect(JSON.parse(notification.body)).toEqual({pending:1,complete:true,observed:1,total:1});expect(renewalCount).toHaveBeenCalledExactlyOnceWith(customer);
  expect(loaded.body).toContain('data-renewal-count');
  expect(seen[0].headers.cookie).toBeUndefined();expect(seen[0].headers['x-iassetspro-owner-proof']).not.toBe('forged');
  const saved=await call('/customer/pilot/license-draft?review=1',session,'POST','module=repairs&action=revoke&reference=gateway-test');
  expect(saved.status).toBe(303);
  const path=saved.headers.location!,id=path.split('/')[4];
  statuses.mockResolvedValue(new Map([[id,'not-confirmed']]));
  expect((await call(path,session)).body).toContain('Applying license change');
  expect(send.mock.calls[0][1].id).toEqual(id);
  expect(seen.at(-1)?.url).toBe('/customer/pilot/requests/'+id);
  const count=seen.length;
  expect((await call('/security',session)).status).toBe(200);
  expect((await call('/customer/pilot/license-draft',session,'POST','factor=123456')).status).toBe(503);
  expect(seen.length).toBe(count);
  policy.revision='4'.repeat(64);
  expect((await call('/overview',session)).body).toContain('Welcome back');
  expect(seen.length).toBe(count);
 }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});view.closeAllConnections();await new Promise<void>(resolve=>view.close(()=>resolve()));}
});

describe('scoped renewal notification and navigation',()=>{
 it('counts independently of module inspection; protects the endpoint and distinguishes unavailable evidence',async()=>{
  const renewalCount=vi.fn().mockResolvedValue(3);
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,renewalCount});
  try{
   expect((await call('/notifications/renewals')).status).toBe(401);
   expect((await call('/notifications/renewals',{authorization:auth},'POST')).status).toBe(405);
   const seen=await call('/notifications/renewals',{authorization:auth});
   expect(seen.status).toBe(200);expect(seen.headers['content-type']).toContain('application/json');expect(seen.headers['cache-control']).toBe('private, no-store');
   expect(JSON.parse(seen.body)).toEqual({pending:3,complete:true,observed:1,total:1});
   expect(renewalCount).toHaveBeenCalledExactlyOnceWith(customer);expect(inspect).not.toHaveBeenCalled();
   renewalCount.mockResolvedValueOnce(null);const missing=await call('/notifications/renewals',{authorization:auth});expect(JSON.parse(missing.body)).toEqual({pending:0,complete:false,observed:0,total:1});
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
 it('marks active top-level navigation and links to the renewal inbox with a visible status indicator',async()=>{
  const renewals=vi.fn().mockResolvedValue([]),renewalCount=vi.fn().mockResolvedValue(1);
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,renewals,renewalCount});
  try{
   const r=await call('/renewals',{authorization:auth});expect(r.status).toBe(200);
   expect(r.body).toContain('class="navlink active" href="/renewals" aria-current="page"');
   expect(r.body).toContain('data-renewal-count');expect(r.body).toContain('/notifications/renewals');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
 it('loads the renewal inbox before slow legacy module inspection on overview',async()=>{
  const renewals=vi.fn().mockResolvedValue([{id:'d2f99f10-c390-489d-a089-cb3195e5f211',months:3,status:'pending',items:[],createdAt:'2027-01-01T00:00:00.000Z'}]);
  let now=Date.now();const time=vi.spyOn(Date,'now').mockImplementation(()=>now);
  inspect.mockImplementationOnce(async()=>{now+=2501;return snapshot;});
  handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses,renewals});
  try{const r=await call('/overview',{authorization:auth});expect(r.body).toContain('1 pending customer renewal request');expect(renewals).toHaveBeenCalledExactlyOnceWith(customer);}
  finally{time.mockRestore();handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });
});
