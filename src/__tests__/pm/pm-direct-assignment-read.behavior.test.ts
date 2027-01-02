import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m=vi.hoisted(()=>({
  session:vi.fn(),admin:vi.fn(),permission:vi.fn(),modules:vi.fn(),scope:vi.fn(),access:vi.fn(),assignments:vi.fn(),
}));
vi.mock('@/lib/auth',()=>({getSession:m.session,isAdmin:m.admin,hasPermission:m.permission}));
vi.mock('@/lib/module-access.server',()=>({getUnavailableOperationalModules:m.modules}));
vi.mock('@/lib/plant-scope',()=>({getPlantScope:m.scope,canAccessPlantStrict:m.access}));
vi.mock('@/lib/db',()=>({db:{pmScheduleTask:{findMany:m.assignments}}}));
vi.mock('@/services/pm/pmAssignment.service',()=>({createPmAssignment:vi.fn(),createPmAssignmentBatch:vi.fn()}));
import { GET } from '@/app/api/pm-assignments/route';
const request=()=>new NextRequest('http://localhost/api/pm-assignments?isActive=true');

describe('direct PM assignment register read permission and meter privacy',()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    m.session.mockReturnValue({userId:'planner-1'});
    m.admin.mockReturnValue(false);
    m.permission.mockImplementation((_session,permission)=>permission==='pm_schedules.view');
    m.modules.mockResolvedValue([]);
    m.scope.mockResolvedValue({isSystemWide:false,isScoped:false,plantId:null,accessiblePlantIds:['plant-1'],denyAccess:false});
    m.assignments.mockResolvedValue([]);
  });
  it('rejects signed-in users without PM permission before reading the register',async()=>{
    m.permission.mockReturnValue(false);
    expect((await GET(request())).status).toBe(403);
    expect(m.assignments).not.toHaveBeenCalled();
  });
  it('rejects PM read when the required Assets module is inactive',async()=>{
    m.modules.mockResolvedValue(['assets']);
    expect((await GET(request())).status).toBe(403);
    expect(m.modules).toHaveBeenCalledWith(['pm_schedules','assets']);
    expect(m.assignments).not.toHaveBeenCalled();
  });
  it('includes only scoped direct assignments and does not expose a foreign meter',async()=>{
    m.assignments.mockResolvedValue([
      {id:'assignment-1',assetId:'asset-1',componentId:'part-1',assetMeter:{id:'meter1',assetId:'asset-1',componentId:null}},
      {id:'assignment-2',assetId:'asset-1',componentId:'part-1',assetMeter:{id:'meter2',assetId:'asset-2',componentId:null}},
      {id:'assignment-3',assetId:'asset-1',componentId:'part-1',assetMeter:{id:'meter3',assetId:'asset-1',componentId:'part-2'}},
    ]);
    const result=await GET(request());
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(m.assignments).toHaveBeenCalledWith(expect.objectContaining({
      where:expect.objectContaining({scheduleId:null,isActive:true,asset:{plantId:{in:['plant-1']}}}),
      include:expect.objectContaining({assetMeter:{select:expect.objectContaining({assetId:true,componentId:true,lastReadingAt:true,isActive:true})}}),
    }));
    const rows=(await result.json()).data;
    expect(rows[0].assetMeter.id).toBe('meter1');
    expect(rows[1].assetMeter).toBeNull();
    expect(rows[2].assetMeter).toBeNull();
  });
});
