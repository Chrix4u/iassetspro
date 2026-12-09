import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const f=vi.hoisted(()=>({session:vi.fn(),find:vi.fn(),users:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{systemModule:{findMany:f.find},user:{findMany:f.users}}}));
vi.mock('@/lib/auth',()=>({getSession:f.session,isAdmin:(s:{roles:string[]})=>s.roles.includes('admin'),hasPermission:(s:{permissions:string[]},p:string)=>s.permissions.includes(p)}));
import {GET} from '../route';
const mod=(code:string,enabled:boolean)=>({id:code,code,name:code,isSystemLicensed:true,isCore:false,validFrom:null,validUntil:null,companyModules:[{companyId:'__default__',isActive:true,isEnabled:enabled,licensedAt:new Date('2024-01-01')} ]});
const request=()=>GET(new NextRequest('http://localhost/api/modules'));
describe('module catalog visibility',()=>{
 beforeEach(()=>{vi.clearAllMocks();f.session.mockReturnValue({roles:[],permissions:[]});f.find.mockResolvedValue([mod('core',true),mod('repairs',true),mod('pm_schedules',false),{...mod('assets',false),isSystemLicensed:false,licenseKey:'private-test-key'},{...mod('inventory',true),companyModules:[]}]);f.users.mockResolvedValue([]);});
 it('hides inactive modules from ordinary users',async()=>{const res=await request();expect(res.status).toBe(200);expect((await res.json()).data.map((m:{code:string})=>m.code)).toEqual(['core','repairs']);});
 it('shows licensed inactive modules only to activation managers, hides unlicensed modules and vendor credentials',async()=>{for(const actor of [{roles:['admin'],permissions:[]},{roles:[],permissions:['modules.manage']}]){f.session.mockReturnValue(actor);const res=await request();const data=(await res.json()).data;expect(data.find((m:{code:string})=>m.code==='pm_schedules')).toMatchObject({isLicensed:true,isOperational:false});expect(data.map((m:{code:string})=>m.code)).toEqual(['core','repairs','pm_schedules']);expect(JSON.stringify(data)).not.toContain('private-test-key');}});
 it('requires authentication',async()=>{f.session.mockReturnValue(null);expect((await request()).status).toBe(401);expect(f.find).not.toHaveBeenCalled();});
});
