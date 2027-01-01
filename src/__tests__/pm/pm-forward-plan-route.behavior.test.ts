import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mock = vi.hoisted(() => ({
  session: vi.fn(), admin: vi.fn(), permission: vi.fn(),
  plantScope: vi.fn(), canAccess: vi.fn(),
  assignments: vi.fn(), executions: vi.fn(), modules: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({
  getSession: mock.session, isAdmin: mock.admin, hasPermission: mock.permission,
}));
vi.mock('@/lib/plant-scope', () => ({
  getPlantScope: mock.plantScope, canAccessPlantStrict: mock.canAccess,
}));
vi.mock('@/lib/module-access.server', () => ({ getUnavailableOperationalModules: mock.modules }));
vi.mock('@/lib/db', () => ({
  db: {
    pmScheduleTask: { findMany: mock.assignments },
    workOrderTaskExecution: { findMany: mock.executions },
  },
}));
import { GET } from '@/app/api/pm-assignments/forward-plan/route';

const request = (plantId = '') => new NextRequest(
  'http://localhost/api/pm-assignments/forward-plan' +
    (plantId ? '?plantId=' + encodeURIComponent(plantId) : ''),
);
const fixture = {
  id: 'pm-1', assetId: 'asset-1', componentId: 'bearing-1',
  pmType: 'tbm', basis: 'calendar', activityMode: 'inspection',
  equipmentState: 'running', estimatedMinutes: 45,
  nextDueDate: new Date('2026-11-09T19:00:00.000Z'), nextDueReading: null,
  recurrenceBasis: 'fixed_schedule', recurrenceAnchorDate: new Date('2026-10-09T19:00:00Z'),
  frequencyInterval: 1, frequencyUnit: 'months',
  lastGeneratedCycleKey: 'tbm:pm-1:2026-11-09T19:00:00.000Z',
  asset: { name: 'Mercerizer C314', assetTag: 'C314', plantId: 'plant-1',
    criticality: 'critical', status: 'operational', plant: { name: 'Weaving Plant' } },
  component: { id: 'bearing-1', assetId: 'asset-1', componentType: 'part', lifecycleStatus: 'operational', name: 'Bearing', componentCode: 'C314-21-02' },
  pmTask: { plantId: 'plant-1', taskNumber: 8, description: 'Vibration check' },
  assetMeter: null,
};
describe('plant-scoped enterprise PM forward register', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.session.mockReturnValue({ userId: 'planner-1' });
    mock.admin.mockReturnValue(false);
    mock.permission.mockReturnValue(true);
    mock.modules.mockResolvedValue([]);
    mock.plantScope.mockResolvedValue({ isSystemWide: false, isScoped: false,
      plantId: null, accessiblePlantIds: ['plant-1'], denyAccess: false });
    mock.canAccess.mockImplementation((_scope, id) => id === 'plant-1');
    mock.assignments.mockResolvedValue([fixture]);
    mock.executions.mockResolvedValue([]);
  });
  it('requires authenticated read permission before querying the PM register', async () => {
    mock.session.mockReturnValue(null);
    expect((await GET(request())).status).toBe(401);
    expect(mock.assignments).not.toHaveBeenCalled();
    mock.session.mockReturnValue({ userId: 'planner-1' });
    mock.permission.mockReturnValue(false);
    expect((await GET(request())).status).toBe(403);
    expect(mock.assignments).not.toHaveBeenCalled();
  });
  it('enforces all accessible plant IDs, never unrestricted where for regular users', async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mock.assignments).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        asset: { is: { plantId: { in: ['plant-1'] } } },
        isActive: true,
      }),
    }));
    const data = (await response.json()).data;
    expect(data.items[0]).toMatchObject({
      id: 'pm-1', plantId: 'plant-1', assetCriticality: 'critical',
      basis: 'calendar', estimatedMinutes: 45,
      recurrenceBasis: 'fixed_schedule', recurrenceAnchorDate: '2026-10-09T19:00:00.000Z',
      frequencyInterval: 1, frequencyUnit: 'months',
    });
  });
  it('denies an unauthorized plant selector', async () => {
    const result = await GET(request('plant-2'));
    expect(result.status).toBe(403);
    expect(mock.assignments).not.toHaveBeenCalled();
  });
  it('narrows a permitted large-company register to one explicitly chosen plant', async () => {
    const response = await GET(request('plant-1'));
    expect(response.status).toBe(200);
    expect(mock.assignments).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        asset: { is: { plantId: 'plant-1' } },
      }),
    }));
  });

  it('returns no records for a user with no accessible plants', async () => {
    mock.plantScope.mockResolvedValue({ isSystemWide: false, isScoped: false,
      plantId: null, accessiblePlantIds: [], denyAccess: false });
    mock.assignments.mockResolvedValue([]);
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mock.assignments).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ asset: { is: { plantId: { in: [] } } } }),
    }));
    expect(mock.executions).not.toHaveBeenCalled();
  });
  it('matches only the current due-cycle work order, not a previous cycle', async () => {
    mock.executions.mockResolvedValue([
      { pmScheduleTaskId: 'pm-1', pmDueCycleKey: 'tbm:pm-1:2026-10-01', workOrder: {
        id: 'wo-old', woNumber: 'WO-OLD', status: 'planned', plantId: 'plant-1', assetId: 'asset-1' } },
      { pmScheduleTaskId: 'pm-1', pmDueCycleKey: fixture.lastGeneratedCycleKey, workOrder: {
        id: 'wo-current', woNumber: 'WO-CURRENT', status: 'draft', plantId: 'plant-1', assetId: 'asset-1' } },
    ]);
    const response = await GET(request());
    expect((await response.json()).data.items[0].openWorkOrder).toMatchObject({
      id: 'wo-current', woNumber: 'WO-CURRENT', status: 'draft',
    });
    expect(mock.executions).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        pmScheduleTaskId: { in: ['pm-1'] },
        workOrder: { is: { type: 'preventive', status: { notIn: ['closed', 'cancelled'] }, plantId: { in: ['plant-1'] } } },
      }),
    }));
  });
  it('preserves supervisor-verified work-order ownership until planner closeout', async () => {
    mock.executions.mockResolvedValue([{
      pmScheduleTaskId: 'pm-1', pmDueCycleKey: fixture.lastGeneratedCycleKey,
      workOrder: { id: 'verified-wo', woNumber: 'WO-VERIFIED', status: 'verified', plantId: 'plant-1', assetId: 'asset-1' },
    }]);
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).data.items[0].openWorkOrder).toMatchObject({id:'verified-wo',status:'verified'});
    // Even with corrupt/mock rows returned outside the query, terminal WOs
    // cannot be presented as open execution ownership.
    mock.executions.mockResolvedValue([{
      pmScheduleTaskId:'pm-1',pmDueCycleKey:fixture.lastGeneratedCycleKey,
      workOrder:{id:'closed-wo',woNumber:'WO-CLOSED',status:'closed',plantId:'plant-1',assetId:'asset-1'},
    }]);
    expect((await (await GET(request())).json()).data.items[0].openWorkOrder).toBeNull();
  });
  it('does not link a prior generated key after the configured calendar or usage cycle changes', async () => {
    const calendar={...fixture,nextDueDate:new Date('2026-12-09T19:00:00Z')};
    const meter={...fixture,id:'meter-1',basis:'meter',nextDueDate:null,nextDueReading:2000,lastGeneratedCycleKey:'ubm:meter-1:1000'};
    mock.assignments.mockResolvedValue([calendar,meter]);
    mock.executions.mockResolvedValue([calendar,meter].map(row=>({
      pmScheduleTaskId:row.id,pmDueCycleKey:row.lastGeneratedCycleKey,
      workOrder:{id:'old-'+row.id,woNumber:'WO-OLD',status:'verified',plantId:'plant-1',assetId:'asset-1'},
    })));
    const {data}=await (await GET(request())).json();
    expect(data.items.map((item:{openWorkOrder:unknown})=>item.openWorkOrder)).toEqual([null,null]);
  });
  it('does not disclose a work order belonging to another plant even when linked incorrectly', async () => {
    mock.executions.mockResolvedValue([
      { pmScheduleTaskId: 'pm-1', pmDueCycleKey: fixture.lastGeneratedCycleKey,
        workOrder: { id: 'other', woNumber: 'WO-OTHER-PLANT', status: 'draft', plantId: 'plant-2' } },
    ]);
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect((await res.json()).data.items[0].openWorkOrder).toBeNull();
  });
  it('uses only real active meter readings and flags legacy frequency for review', async () => {
    mock.assignments.mockResolvedValue([
      { ...fixture, id: 'meter', basis: 'meter', nextDueDate: null,
        nextDueReading: 1600, meterName: 'Run Hours', frequencyUnit: 'h', assetMeter: { assetId: 'asset-1', componentId: null, isActive: true, currentValue: 1595,
          name: 'Run Hours', unit: 'h', lastReadingAt: new Date('2026-11-09T10:00:00Z') } },
      { ...fixture, id: 'legacy', basis: null },
    ]);
    const res = await GET(request());
    const items = (await res.json()).data.items;
    expect(items[0]).toMatchObject({ basis: 'meter', meterValue: 1595, nextDueReading: 1600 });
    expect(items[1].basis).toBe('legacy_review');
  });
  it('denies generic work-order viewers and disabled PM or Assets modules', async () => {
    mock.permission.mockImplementation((_session, permission) => permission === 'work_orders.view');
    expect((await GET(request())).status).toBe(403);
    mock.permission.mockReturnValue(true);
    mock.modules.mockResolvedValue(['assets']);
    expect((await GET(request())).status).toBe(403);
    expect(mock.assignments).not.toHaveBeenCalled();
  });
  it('refuses unobserved, foreign, wrong-part and wrong-unit meters while retaining observed zero', async () => {
    const meter = {assetId:'asset-1',componentId:null,isActive:true,currentValue:0,name:'Run Hours',unit:'h',lastReadingAt:new Date('2026-11-09T10:00:00Z')};
    const task = {...fixture,basis:'meter',meterName:'Run Hours',frequencyUnit:'h',nextDueReading:10};
    mock.assignments.mockResolvedValue([ {...task,assetMeter:meter}, ...[ {lastReadingAt:null}, {assetId:'foreign'}, {componentId:'foreign'}, {unit:'m'}, {lastReadingAt:new Date('2100-01-01')} ].map((patch,i)=>({...task,id:'bad-'+i,assetMeter:{...meter,...patch}})) ]);
    const {data}=await (await GET(request())).json();
    expect(data.items[0].meterValue).toBe(0);
    for(const item of data.items.slice(1)) expect(item).toMatchObject({meterValue:null,meterName:null,meterUnit:null,meterLastReadingAt:null});
  });
  it('does not commit unknown cycles or incorrectly linked work orders and flags invalid part targets',async()=>{
    mock.assignments.mockResolvedValue([{...fixture,lastGeneratedCycleKey:null},{...fixture,id:'bad-part',component:{...fixture.component,assetId:'foreign'}},{...fixture,id:'other-machine'}]);
    mock.executions.mockResolvedValue([{pmScheduleTaskId:'pm-1',pmDueCycleKey:null,workOrder:{id:'x',woNumber:'X',status:'draft',plantId:'plant-1',assetId:'asset-1'}},{pmScheduleTaskId:'other-machine',pmDueCycleKey:fixture.lastGeneratedCycleKey,workOrder:{id:'y',woNumber:'Y',status:'draft',plantId:'plant-1',assetId:'foreign'}}]);
    const {data}=await (await GET(request())).json();
    expect(data.items.every((item:{openWorkOrder:unknown})=>item.openWorkOrder===null)).toBe(true);
    expect(data.items[1]).toMatchObject({basis:'legacy_review',componentName:null,componentCode:null});
  });
  it('fails clearly instead of returning a silently truncated plant-wide forecast', async () => {
    mock.assignments.mockResolvedValue(Array(10001).fill(fixture));
    const response = await GET(request());
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/Select one plant/);
    expect(mock.executions).not.toHaveBeenCalled();
  });
});

