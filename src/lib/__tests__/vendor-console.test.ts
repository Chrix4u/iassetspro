// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash } from 'node:crypto';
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
const records=parseConsoleOperators({version:1,operators:[{id:'vendor',tokenHash:createHash('sha256').update(token).digest('hex'),customers:['pilot']},{id:'reviewer',tokenHash:createHash('sha256').update(secondToken).digest('hex'),customers:'all'}]});
const operators=vi.fn(()=>records);const audit=vi.fn();
let host:string, handler:(req:IncomingMessage,res:ServerResponse)=>Promise<void>;
const server=createServer((req,res)=>void handler(req,res));
function call(path='/',headers:Record<string,string>={},method='GET'){return new Promise<{status:number|undefined;headers:IncomingMessage['headers'];body:string}>((resolve,reject)=>{const req=request('http://'+host+path,{headers,method},res=>{let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});req.on('error',reject);req.end();});}
beforeAll(async()=>{await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));host='127.0.0.1:'+(server.address() as AddressInfo).port;handler=createVendorConsoleHandler({host,operators,audit,list,inspect});});
afterAll(async()=>{await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));});
beforeEach(()=>{vi.clearAllMocks();operators.mockReturnValue(records);inspect.mockResolvedValue(snapshot);});
describe('private vendor browser console HTTP boundary',()=>{
 it('requires loopback host and valid scoped registry',()=>{expect(()=>createVendorConsoleHandler({host:'example.test',operators,audit,list,inspect})).toThrow();expect(()=>parseConsoleOperators({version:1,operators:[{id:'vendor',tokenHash:'short',customers:['pilot']}]})).toThrow();expect(()=>parseConsoleOperators({version:1,operators:[records[0],{...records[0],id:'another'}]})).toThrow();});
 it('rejects anonymous and invalid credentials without listing or inspecting',async()=>{for(const headers of ([{},{authorization:'Basic invalid'}] as Record<string,string>[])){const r=await call('/',headers);expect(r.status).toBe(401);expect(r.headers['www-authenticate']).toContain('Basic');}expect(list).not.toHaveBeenCalled();expect(inspect).not.toHaveBeenCalled();});
 it('rejects proxy headers and foreign Host before authentication',async()=>{for(const headers of ([{host:'example.test',authorization:auth},{'x-forwarded-for':'127.0.0.1',authorization:auth}] as Record<string,string>[]))expect((await call('/',headers)).status).toBe(403);expect(list).not.toHaveBeenCalled();});
 it('serves a private responsive inventory without connection secrets',async()=>{const r=await call('/',{authorization:auth});expect(r.status).toBe(200);expect(r.body).toContain('pilot.example.test');expect(r.body).toContain('/customer/pilot');expect(r.body).not.toContain('pilot_db');expect(r.body).not.toContain('other.example.test');expect(audit).toHaveBeenCalledWith({operatorId:'vendor',action:'list',outcome:'allowed'});expect(r.headers['cache-control']).toBe('private, no-store');expect(r.headers['content-security-policy']).toContain("default-src 'none'");expect(inspect).not.toHaveBeenCalled();});
 it('inspects only a registered target and escapes database strings',async()=>{const r=await call('/customer/pilot',{authorization:auth});expect(r.status).toBe(200);expect(r.body).toContain('&lt;script&gt;unsafe&lt;/script&gt;');expect(r.body).not.toContain('<script>');expect(r.body).toContain('repairs');expect(inspect).toHaveBeenCalledExactlyOnceWith(customer);expect((await call('/customer/unknown',{authorization:auth})).status).toBe(404);expect(inspect).toHaveBeenCalledTimes(1);});
 it('rejects cross-customer direct access and applies credential revocation on the next request',async()=>{expect((await call('/customer/other',{authorization:auth})).status).toBe(404);expect(inspect).not.toHaveBeenCalled();expect(audit).toHaveBeenCalledWith({operatorId:'vendor',action:'inspect',customerId:'other',outcome:'denied'});operators.mockReturnValueOnce([records[1]]);expect((await call('/',{authorization:auth})).status).toBe(401);expect(inspect).not.toHaveBeenCalled();});
 it('recognizes separate all-customer operator and rejects swapped credentials',async()=>{const r=await call('/',{authorization:secondAuth});expect(r.status).toBe(200);expect(r.body).toContain('other.example.test');expect(audit).toHaveBeenCalledWith({operatorId:'reviewer',action:'list',outcome:'allowed'});expect((await call('/',{authorization:'Basic '+Buffer.from('reviewer:'+token).toString('base64')})).status).toBe(401);});
 it('rejects all mutations and hides backend failure details',async()=>{expect((await call('/customer/pilot',{authorization:auth},'POST')).status).toBe(405);expect(inspect).not.toHaveBeenCalled();inspect.mockRejectedValueOnce(new Error('postgres://private-credential'));const r=await call('/customer/pilot',{authorization:auth});expect(r.status).toBe(503);expect(r.body).not.toContain('private-credential');});
});
