import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const f=vi.hoisted(()=>({session:vi.fn(),find:vi.fn(),users:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{systemModule:{findMany:f.find},user:{findMany:f.users}}}));
vi.mock('@/lib/auth',()=>({getSession:f.session,isAdmin:(s:{roles:string[]})=>s.roles.includes('admin'),hasPermission:(s:{permissions:string[]},p:string)=>s.permissions.includes(p)}));
import {GET} from '../route';
const mod=(code:string,enabled:boolean)=>({id:code,code,name:code,isSystemLicensed:true,isCore:false,validFrom:null,validUntil:null,companyModules:[{companyId:'__default__',isActive:true,isEnabled:enabled,licensedAt:new Date('2024-01-01')} ]});
const request=(view='')=>GET(new NextRequest('http://localhost/api/modules'+view));
afterEach(()=>vi.unstubAllEnvs());
describe('module catalog visibility',()=>{
 beforeEach(()=>{vi.clearAllMocks();f.session.mockReturnValue({roles:[],permissions:[]});f.find.mockResolvedValue([mod('core',true),mod('repairs',true),mod('pm_schedules',false),{...mod('assets',false),isSystemLicensed:false,licenseKey:'private-test-key'},{...mod('inventory',true),companyModules:[]}]);f.users.mockResolvedValue([]);});
 it('hides inactive modules from ordinary users',async()=>{const res=await request();expect(res.status).toBe(200);expect((await res.json()).data.map((m:{code:string})=>m.code)).toEqual(['core','repairs']);});
 it('shows licensed inactive modules only to activation managers, hides unlicensed modules and vendor credentials',async()=>{for(const actor of [{roles:['admin'],permissions:[]},{roles:[],permissions:['modules.manage']}]){f.session.mockReturnValue(actor);const res=await request();const data=(await res.json()).data;expect(data.find((m:{code:string})=>m.code==='pm_schedules')).toMatchObject({isLicensed:true,isOperational:false});expect(data.map((m:{code:string})=>m.code)).toEqual(['core','repairs','pm_schedules']);expect(JSON.stringify(data)).not.toContain('private-test-key');}});
 it('shows genuine expiry timestamps and renewal history only for assigned licenses in the explicit client catalog',async()=>{
  const expired=new Date('2020-01-07T01:36:34Z'),future=new Date('2099-01-07T01:36:34Z'),starts=new Date('2098-01-07T01:36:34Z');
  f.find.mockResolvedValue([mod('core',true),{...mod('repairs',true),validUntil:future},{...mod('inventory',true),validUntil:expired},{...mod('tools',false),validFrom:starts,validUntil:future},{...mod('assets',false),isSystemLicensed:false,validUntil:expired,licenseKey:'private-key'},{...mod('reports',true),validUntil:expired,companyModules:[{companyId:'different-company',isActive:true,isEnabled:true,licensedAt:new Date()}]},{...mod('analytics',true),validUntil:expired,companyModules:[{companyId:'__default__',isActive:false,isEnabled:true,licensedAt:new Date()}]},{...mod('pm_schedules',true),validUntil:future,companyModules:[{companyId:'__default__',isActive:true,isEnabled:true,licensedAt:null}]}]);
  for(const actor of [{roles:['admin'],permissions:[]},{roles:[],permissions:['modules.manage']},{roles:[],permissions:['system_settings.view']}]){
   f.session.mockReturnValue(actor);
   const data=(await (await request('?view=activation')).json()).data;
   expect(data.map((m:{code:string})=>m.code)).toEqual(['core','repairs','inventory','tools']);
   expect(data.find((m:{code:string})=>m.code==='repairs')).toMatchObject({validUntil:future.toISOString(),isLicensed:true,isOperational:true,licenseKey:null});
   expect(data.find((m:{code:string})=>m.code==='inventory')).toMatchObject({validUntil:expired.toISOString(),isLicensed:false,isOperational:false});
   expect(data.find((m:{code:string})=>m.code==='tools')).toMatchObject({validFrom:starts.toISOString(),validUntil:future.toISOString(),isLicensed:false,isOperational:false});
   expect(JSON.stringify(data)).not.toContain('private-key');
   expect((await (await request()).json()).data.map((m:{code:string})=>m.code)).toEqual(['core','repairs']);
  }
  f.session.mockReturnValue({roles:[],permissions:[]});
  const ordinary=(await (await request('?view=activation')).json()).data;
  expect(ordinary.map((m:{code:string})=>m.code)).toEqual(['core','repairs']);
  expect(ordinary.find((m:{code:string})=>m.code==='repairs').validUntil).toBeNull();
 });
 it('does not reveal even owner-assigned PM licenses in the GTP Repairs pilot activation catalog',async()=>{
  vi.stubEnv('IASSETSPRO_DEPLOYMENT_PROFILE','repairs-pilot');
  f.session.mockReturnValue({roles:[],permissions:['system_settings.view']});
  f.find.mockResolvedValue([mod('core',true),{...mod('repairs',true),validUntil:new Date('2099-01-07T01:36:34Z')},{...mod('pm_schedules',true),validUntil:new Date('2020-01-07T01:36:34Z')},mod('production',true)]);
  const data=(await (await request('?view=activation')).json()).data;
  expect(data.map((m:{code:string})=>m.code)).toEqual(['core','repairs']);
  expect(data.find((m:{code:string})=>m.code==='repairs')).toMatchObject({installationProfile:'repairs-pilot',validUntil:'2099-01-07T01:36:34.000Z'});
 });
 it('advertises renewal only to authorized managers when commissioned, never outside activation catalog',async()=>{
  vi.stubEnv('IASSETSPRO_MODULE_RENEWALS_ENABLED','true');
  f.find.mockResolvedValue([mod('core',true),{...mod('repairs',true),validFrom:new Date('2026-01-01'),validUntil:new Date('2099-01-07')},mod('inventory',true)]);
  f.session.mockReturnValue({roles:['admin'],permissions:[]});
  let data=(await (await request('?view=activation')).json()).data;
  expect(data.find((m:{code:string})=>m.code==='repairs')).toMatchObject({renewalEligible:true,renewalRequestsEnabled:true});
  expect(data.find((m:{code:string})=>m.code==='core')).toMatchObject({renewalEligible:false,renewalRequestsEnabled:true});
  expect(data.find((m:{code:string})=>m.code==='inventory')).toMatchObject({renewalEligible:false});
  expect((await (await request()).json()).data.every((m:{renewalEligible?:boolean})=>!m.renewalEligible)).toBe(true);
  f.session.mockReturnValue({roles:[],permissions:['system_settings.view']});
  data=(await (await request('?view=activation')).json()).data;expect(data.every((m:{renewalEligible?:boolean;renewalRequestsEnabled?:boolean})=>!m.renewalEligible&&!m.renewalRequestsEnabled)).toBe(true);
 });
 it('requires authentication',async()=>{f.session.mockReturnValue(null);expect((await request()).status).toBe(401);expect(f.find).not.toHaveBeenCalled();});
});
