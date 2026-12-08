// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequestLedger } from '../vendor-request-ledger';
import { parseConsoleOperators } from '../vendor-console-operators';
import type { AddressInfo } from 'node:net';
import { createVendorConsoleHandler, type ConsoleDependencies } from '../vendor-console';
import type { VendorCustomer } from '../vendor-customer-registry';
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
 it('renders a scoped request form and downloads a validated unsigned draft only',async()=>{const path='/customer/pilot/license-draft';const form=await call(path,{authorization:auth});expect(form.status).toBe(200);expect(form.body).toContain('Save and download unsigned request');expect(form.headers['content-security-policy']).toContain("form-action 'self'");const body='module=repairs&action=revoke&reference=contract-fixture';const headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};const result=await call(path,headers,'POST',body);expect(result.status).toBe(200);expect(result.headers['content-disposition']).toContain('attachment');const receipt=JSON.parse(result.body);expect(receipt.status).toBe('unsigned');expect(receipt.draft).toEqual({draftOnly:true,customerId:'pilot',environment:'staging',requestedBy:'vendor',manifest:{database:'pilot_db',companyId:'company-1',actorId:'fixture-actor',reference:'contract-fixture',changes:[{code:'repairs',action:'revoke'}]}});expect(audit).toHaveBeenCalledWith({operatorId:'vendor',action:'draft',customerId:'pilot',outcome:'allowed'});expect(JSON.parse((await call(path,headers,'POST',body)).body)).toEqual(receipt);const register=await call('/customer/pilot/requests',{authorization:auth});expect(register.status).toBe(200);expect(register.body).toContain('contract-fixture');expect(register.body).toContain('Status unavailable');statuses.mockResolvedValueOnce(new Map([[receipt.id,'completed']]));expect((await call('/customer/pilot/requests',{authorization:auth})).body).toContain('Execution recorded');statuses.mockRejectedValueOnce(new Error('private error'));const unavailable=await call('/customer/pilot/requests',{authorization:auth});expect(unavailable.body).toContain('Status unavailable');expect(unavailable.body).not.toContain('private error');expect((await call('/customer/pilot/requests',{authorization:secondAuth})).status).toBe(404);expect((await call('/customer/other/requests/'+receipt.id,{authorization:auth})).status).toBe(404);expect(JSON.parse((await call('/customer/pilot/requests/'+receipt.id,{authorization:auth})).body)).toEqual(receipt);operators.mockReturnValueOnce([records[0],{...records[1],reviewCustomers:['pilot']}]);expect((await call('/customer/pilot/requests',{authorization:secondAuth})).body).toContain('contract-fixture');});
 it('denies cross-origin, inspector-only, foreign customer and injected draft inputs',async()=>{const path='/customer/pilot/license-draft';const headers={authorization:auth,origin:'http://'+host,'content-type':'application/x-www-form-urlencoded'};const body='module=repairs&action=revoke&reference=contract-fixture';expect((await call(path,{...headers,origin:'https://foreign.example'},'POST',body)).status).toBe(403);expect((await call(path,{...headers,authorization:secondAuth},'POST',body)).status).toBe(404);expect((await call('/customer/other/license-draft',headers,'POST',body)).status).toBe(404);expect(inspect).not.toHaveBeenCalled();for(const invalid of [body+'&actorId=foreign',body+'&module=core',body+'&module=repairs',body.replace('action=revoke','action=grant')])expect((await call(path,headers,'POST',invalid)).status).toBe(400);});

 it('requires an authenticated exact-host HTTPS proxy and preserves same-origin and read-only checks',async()=>{
  const proxy={host:'iassetsproadmin.lightworldtech.com',token:'c'.repeat(64)};
  handler=createVendorConsoleHandler({host,httpsProxy:proxy,operators,audit,list,inspect,ledger,statuses});
  try{const headers={host:proxy.host,authorization:auth,'x-iassetspro-console-proxy':proxy.token};
   expect((await call('/',{authorization:auth})).status).toBe(403);
   expect((await call('/',{...headers,'x-iassetspro-console-proxy':'d'.repeat(64)})).status).toBe(403);
   expect((await call('/',{...headers,host:'foreign.example'})).status).toBe(403);
   expect((await call('/',{...headers,'x-forwarded-for':'127.0.0.1'})).status).toBe(403);
   expect((await call('/',{...headers,authorization:'Basic invalid'})).status).toBe(401);
   expect((await call('/',headers)).status).toBe(200);
   expect((await call('/customer/other',headers)).status).toBe(404);
   expect((await call('/customer/pilot',headers,'PATCH')).status).toBe(405);
   const path='/customer/pilot/license-draft',form={...headers,'content-type':'application/x-www-form-urlencoded'},body='module=repairs&action=revoke&reference=https-fixture';
   expect((await call(path,{...form,origin:'http://'+host},'POST',body)).status).toBe(403);
   const receipt=await call(path,{...form,origin:'https://'+proxy.host},'POST',body);expect(receipt.status).toBe(200);expect(JSON.parse(receipt.body).status).toBe('unsigned');
  }finally{handler=createVendorConsoleHandler({host,operators,audit,list,inspect,ledger,statuses});}
 });

});
