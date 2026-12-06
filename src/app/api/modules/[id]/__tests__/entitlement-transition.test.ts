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
describe('Company module licensing and activation',()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  f.session.mockReturnValue({userId:'owner',roles:['admin'],permissions:[]});
  f.find.mockResolvedValue(structuredClone(base));
  f.transaction.mockImplementation(async fn=>fn({$executeRaw:f.lock,systemModule:{findUnique:f.find},companyModule:{update:f.update,create:f.create},auditLog:{create:f.audit}}));
  f.update.mockImplementation(async ({data})=>({...base.companyModules[0],...data}));
 });
 it('revokes license and activation atomically with an audit record',async()=>{
  const response=await change({isActive:false});expect(response.status).toBe(200);
  expect((await response.json()).data).toMatchObject({isActive:false,isEnabled:false,isLicensed:false,isOperational:false});
  expect(f.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'company-pm'},data:expect.objectContaining({isEnabled:false,activatedAt:null})}));expect(f.audit).toHaveBeenCalledOnce();
 });
 it('licenses a vendor-authorized but inactive company module without automatically activating it',async()=>{
  f.find.mockResolvedValue({...base,companyModules:[{...base.companyModules[0],isActive:false,isEnabled:false}]});
  const response=await change({isActive:true});expect(response.status).toBe(200);expect((await response.json()).data).toMatchObject({isLicensed:true,isEnabled:false,isOperational:false});
 });
 it('prevents activation-only permissions from changing the license',async()=>{
  f.session.mockReturnValue({userId:'operator',roles:[],permissions:['modules.manage']});expect((await change({isActive:true})).status).toBe(403);expect(f.transaction).not.toHaveBeenCalled();
 });
 it('preserves the vendor authorization and expiry boundary',async()=>{
  f.find.mockResolvedValue({...base,isSystemLicensed:false});expect((await change({isActive:true})).status).toBe(400);expect(f.update).not.toHaveBeenCalled();
 });
 it('refuses to disable platform core',async()=>{
  f.find.mockResolvedValue({...base,code:'core'});expect((await change({isEnabled:false})).status).toBe(400);expect(f.update).not.toHaveBeenCalled();
 });
 it('refuses to enable a revoked company license',async()=>{
  f.find.mockResolvedValue({...base,companyModules:[{...base.companyModules[0],isActive:false,isEnabled:false}]});expect((await change({isEnabled:true})).status).toBe(400);expect(f.update).not.toHaveBeenCalled();
 });
});
