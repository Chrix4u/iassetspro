import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m=vi.hoisted(()=>({session:vi.fn(), list:vi.fn(), submit:vi.fn(), cancel:vi.fn()}));
vi.mock('@/lib/auth',()=>({getSession:m.session,isAdmin:(s:{roles:string[]})=>s.roles.includes('admin'),hasPermission:(s:{permissions:string[]},p:string)=>s.permissions.includes(p)}));
vi.mock('@/lib/module-renewal-store',()=>({listModuleRenewals:m.list,submitModuleRenewal:m.submit,cancelModuleRenewal:m.cancel,RenewalConflict:class RenewalConflict extends Error {}}));
import { GET, POST, PATCH } from '../route';
const id='d2f99f10-c390-489d-a089-cb3195e5f211';
const body={requestId:id,moduleIds:['repairs','assets'],months:12};
const req=(payload:unknown=body)=>new NextRequest('http://localhost/api/modules/renewals',{method:'POST',body:JSON.stringify(payload)});
const admin={userId:'customer-admin',roles:['admin'],permissions:[]};
describe('module renewal routes',()=>{
 beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('IASSETSPRO_MODULE_RENEWALS_ENABLED','true');m.session.mockReturnValue(admin);m.list.mockResolvedValue([]);m.submit.mockResolvedValue({id,status:'pending',months:12,items:[],createdAt:'2027-01-01T00:00:00Z'});});
 afterEach(()=>vi.unstubAllEnvs());
 it('fails closed when commissioning flag absent, with no request storage access',async()=>{vi.stubEnv('IASSETSPRO_MODULE_RENEWALS_ENABLED','');expect((await POST(req())).status).toBe(503);expect(m.submit).not.toHaveBeenCalled();});
 it('requires manager authority even in an installed customer system',async()=>{for(const session of [null,{userId:'reader',roles:[],permissions:['system_settings.view']}]){m.session.mockReturnValue(session);expect((await POST(req())).status).toBe(session?403:401);expect((await GET(new NextRequest('http://localhost/api/modules/renewals'))).status).toBe(session?403:401);}expect(m.submit).not.toHaveBeenCalled();expect(m.list).not.toHaveBeenCalled();});
 it('forwards strict sorted selections and authenticated actor only',async()=>{const r=await POST(req());expect(r.status).toBe(200);expect(m.submit).toHaveBeenCalledWith('customer-admin',{requestId:id,moduleIds:['assets','repairs'],months:12});expect((await r.json()).data.id).toBe(id);});
 it('rejects client supplied price, owner or grant status',async()=>{for(const extra of [{price:1},{companyId:'other'},{status:'paid'},{validUntil:'2099-01-01'}])expect((await POST(req({...body,...extra}))).status).toBe(400);expect(m.submit).not.toHaveBeenCalled();});
 it('allows a manager to cancel only an exact pending request reference, never alter license dates',async()=>{
  m.cancel.mockResolvedValue({id,status:'cancelled'});
  const cancel=(payload:unknown)=>PATCH(new NextRequest('http://localhost/api/modules/renewals',{method:'PATCH',body:JSON.stringify(payload)}));
  expect((await cancel({requestId:id,action:'cancel',validUntil:'2099-01-01'})).status).toBe(400);
  expect(m.cancel).not.toHaveBeenCalled();
  expect((await cancel({requestId:id,action:'cancel'})).status).toBe(200);expect(m.cancel).toHaveBeenCalledWith('customer-admin',id);
  m.session.mockReturnValue({userId:'reader',roles:[],permissions:[]});expect((await cancel({requestId:id,action:'cancel'})).status).toBe(403);
 });
 it('history reads through the authorized installation store and is uncached',async()=>{const res=await GET(new NextRequest('http://localhost/api/modules/renewals'));expect(res.status).toBe(200);expect(res.headers.get('cache-control')).toBe('private, no-store');expect(m.list).toHaveBeenCalledOnce();});
});
