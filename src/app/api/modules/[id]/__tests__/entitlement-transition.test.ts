import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const f=vi.hoisted(()=>({session:vi.fn(),find:vi.fn(),update:vi.fn(),create:vi.fn(),audit:vi.fn(),lock:vi.fn(),transaction:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{$transaction:f.transaction}}));
vi.mock('@/lib/auth',()=>({getSession:f.session,isAdmin:(s:{roles:string[]})=>s.roles.includes('admin'),hasPermission:(s:{permissions:string[]},p:string)=>s.permissions.includes(p)}));
import {PATCH} from '../route';
const now=new Date();
const base={id:'pm',code:'pm_schedules',isCore:false,isSystemLicensed:true,validFrom:null,validUntil:null,companyModules:[{id:'company-pm',companyId:'__default__',isActive:true,isEnabled:true,licensedAt:now,activatedAt:now,licensedBy:'owner',activatedBy:'owner',activationLocked:false}]};
const request=(body:unknown)=>new NextRequest('http://localhost/api/modules/pm',{method:'PATCH',body:JSON.stringify(body)});
const change=(body:unknown)=>PATCH(request(body),{params:Promise.resolve({id:'pm'})});
describe('Customer activation only; owner-exclusive licensing',()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  f.session.mockReturnValue({userId:'owner',roles:['admin'],permissions:[]});
  f.find.mockResolvedValue(structuredClone(base));
  f.transaction.mockImplementation(async fn=>fn({$executeRaw:f.lock,systemModule:{findUnique:f.find},companyModule:{update:f.update,create:f.create},auditLog:{create:f.audit}}));
  f.update.mockImplementation(async ({data})=>({...base.companyModules[0],...data}));
 });
 it('rejects license and unlicense requests even for customer admins or legacy licensing permission holders',async()=>{
  for(const actor of [{userId:'admin',roles:['admin'],permissions:[]},{userId:'delegate',roles:[],permissions:['modules.activate','modules.manage']}]){f.session.mockReturnValue(actor);for(const body of [{isActive:false},{isActive:true},{isActive:true,isEnabled:true},{isSystemLicensed:true},{licensedAt:now.toISOString()},{licensedBy:'admin'},{licenseKey:'test'},{validUntil:now.toISOString()}])expect((await change(body)).status).toBe(403);}
  expect(f.transaction).not.toHaveBeenCalled();
 });
 it('deactivates and reactivates a licensed module without modifying its license or creating a record',async()=>{
  const off=await change({isEnabled:false});expect(off.status).toBe(200);expect((await off.json()).data).toMatchObject({isActive:true,isEnabled:false,isLicensed:true,isOperational:false});
  expect(f.update).toHaveBeenCalledWith({where:{id:'company-pm'},data:{isEnabled:false,activatedAt:null,activatedBy:null}});
  f.find.mockResolvedValue({...base,companyModules:[{...base.companyModules[0],isEnabled:false,activatedAt:null,activatedBy:null}]});
  const on=await change({isEnabled:true});expect(on.status).toBe(200);expect((await on.json()).data).toMatchObject({isActive:true,isEnabled:true,isLicensed:true,isOperational:true});expect(f.create).not.toHaveBeenCalled();expect(f.audit).toHaveBeenCalledTimes(2);
 });
 it('rejects activation by legacy licensing permission alone',async()=>{
  f.session.mockReturnValue({userId:'operator',roles:[],permissions:['modules.activate']});expect((await change({isEnabled:true})).status).toBe(403);expect(f.transaction).not.toHaveBeenCalled();
 });
 it('preserves vendor authorization and expiry and never creates company licenses',async()=>{
  for(const state of [{...base,isSystemLicensed:false},{...base,validUntil:new Date(0)},{...base,companyModules:[]}]){f.find.mockResolvedValue(state);expect((await change({isEnabled:true})).status).toBe(400);}expect(f.update).not.toHaveBeenCalled();expect(f.create).not.toHaveBeenCalled();
 });
 it('refuses to disable platform core',async()=>{
  f.find.mockResolvedValue({...base,code:'core'});expect((await change({isEnabled:false})).status).toBe(400);expect(f.update).not.toHaveBeenCalled();
 });
 it('refuses to enable a revoked company license',async()=>{
  f.find.mockResolvedValue({...base,companyModules:[{...base.companyModules[0],isActive:false,isEnabled:false}]});expect((await change({isEnabled:true})).status).toBe(400);expect(f.update).not.toHaveBeenCalled();
 });
});
