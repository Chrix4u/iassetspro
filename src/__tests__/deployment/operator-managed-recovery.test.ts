// @vitest-environment node
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({session:vi.fn(),admin:vi.fn(),scope:vi.fn()}));
vi.mock('@/lib/auth',()=>({getSession:m.session,isAdmin:m.admin}));
vi.mock('@/lib/plant-scope',()=>({getPlantScope:m.scope}));
import {POST as inspect} from '@/app/api/backups/restore/route';
import {GET as backupStatus,POST as backupAction} from '@/app/api/observability/backups/route';
import {DisasterRecoveryService} from '@/services/observability/disasterRecovery.service';
const payload={format:'iassetspro-backup',version:'3.0.0',exportedAt:'2026-12-01T00:00:00Z',systemInfo:{companyName:'Fixture'},tables:{assets:[{id:'asset-a'}],unsupported:[{id:'x'}]}};
function request(body:unknown=payload,confirm=false){
  const form=new FormData();form.append('file',new File([JSON.stringify(body)],'fixture.json',{type:'application/json'}));form.append('confirm',String(confirm));
  return new NextRequest('http://localhost/api/backups/restore',{method:'POST',body:form});
}
beforeEach(()=>{vi.resetAllMocks();m.session.mockReturnValue({userId:'admin'});m.admin.mockReturnValue(true);m.scope.mockResolvedValue({isSystemWide:true,isScoped:false});DisasterRecoveryService.clear();});
describe('operator-managed recovery safety',()=>{
  it('denies anonymous, ordinary and explicitly plant-scoped export inspection',async()=>{
    m.session.mockReturnValue(null);expect((await inspect(request())).status).toBe(401);
    m.session.mockReturnValue({userId:'actor'});m.admin.mockReturnValue(false);expect((await inspect(request())).status).toBe(403);
    m.admin.mockReturnValue(true);m.scope.mockResolvedValue({isSystemWide:false,isScoped:true,plantId:'a'});expect((await inspect(request())).status).toBe(403);
  });
  it('allows bounded read-only inspection but rejects live execution',async()=>{
    const res=await inspect(request());expect(res.status,await res.clone().text()).toBe(200);
    expect((await res.json()).data).toMatchObject({preview:true,restoreSupported:false,tables:{assets:{count:1,conflicts:null}},totals:{records:2,conflicts:null,ignoredTables:1}});
    expect((await inspect(request(payload,true))).status).toBe(409);
    expect((await inspect(request({...payload,tables:{assets:'not a table'}}))).status).toBe(400);
    expect((await inspect(request({...payload,version:'3.bad'}))).status).toBe(400);
  });
  it('rejects legacy simulated backup and deletion operations and never reports a false success',async()=>{
    const base='http://localhost/api/observability/backups';
    expect((await backupStatus(new NextRequest(base))).status).toBe(503);
    for(const action of ['backup','verify','delete','enforce-retention','create-schedule']){
      expect((await backupAction(new NextRequest(base,{method:'POST',body:JSON.stringify({action}),headers:{'Content-Type':'application/json'}}))).status).toBe(409);
    }
    const result=await DisasterRecoveryService.triggerBackup({type:'full'});
    expect(result.status).toBe('failed');
    const verification=await DisasterRecoveryService.verifyBackup(result.id);
    expect(verification.status).toBe('failure');
    expect(Object.values(verification.checks).every(check=>!check)).toBe(true);
  });
});
