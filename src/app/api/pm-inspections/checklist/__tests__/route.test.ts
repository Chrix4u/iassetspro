import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  session: vi.fn(), scope: vi.fn(), plantAccess: vi.fn(),
  asset: vi.fn(), tasks: vi.fn(), points: vi.fn(), pending: vi.fn(), links: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({
  getSession: mocks.session,
  hasPermission: () => true,
  isAdmin: () => false,
}));
vi.mock('@/lib/plant-scope', () => ({
  getPlantScope: mocks.scope,
  canAccessPlantStrict: mocks.plantAccess,
}));
vi.mock('@/lib/db', () => ({
  db: {
    asset: { findUnique: mocks.asset },
    pmScheduleTask: { findMany: mocks.tasks },
    componentInspectionPoint: { findMany: mocks.points },
    componentInspectionRecord: { findMany: mocks.pending },
    pmInspectionTaskPoint: { findMany: mocks.links },
  },
}));

import { GET } from '@/app/api/pm-inspections/checklist/route';
import { missingInspectionTaskMappings } from '@/lib/pm-task-point-scope';

function request(assetId = 'asset-1', equipmentState = 'running') {
  const params = new URLSearchParams({ assetId, equipmentState });
  return new NextRequest('http://localhost/api/pm-inspections/checklist?' + params.toString());
}
async function get(assetId?: string, state?: string) {
  const response = await GET(request(assetId, state));
  return { status: response.status, body: await response.json() };
}

describe('generated machine inspection checklist (read-only, plant-scoped)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.session.mockReturnValue({ userId: 'technician-1' });
    mocks.scope.mockResolvedValue({ denyAccess: false, isScoped: true, plantId: 'plant-1' });
    mocks.plantAccess.mockReturnValue(true);
    mocks.asset.mockResolvedValue({ id: 'asset-1', name: 'Mercerizer C314', assetTag: 'C314', plantId: 'plant-1' });
    mocks.tasks.mockResolvedValue([{
      id: 'assgn-1', assetId: 'asset-1', componentId: 'bearing-1', pmTaskId: 'pm-1',
      component: { id: 'bearing-1', assetId: 'asset-1', name: 'Drive bearing', componentCode: 'C314-21-02', componentType: 'part' },
      pmTask: { id: 'pm-1', taskNumber: 5, description: 'Measure bearing vibration', taskType: 'measure' },
      pmType: 'tbm', basis: 'calendar', nextDueDate: new Date(), nextDueReading: null,
      equipmentState: 'running',
    }]);
    mocks.points.mockResolvedValue([{
      id: 'vib', componentId: 'bearing-1', name: 'Vibration',
      description: null, inspectionType: 'measurement', parameterKey: 'vibration',
      normalRange: '{"min":0,"max":4.5,"unit":"mm/s"}', frequency: 'weekly',
      nextInspection: new Date('2026-11-01T00:00:00Z'),
      records: [],
    }]);
    mocks.pending.mockResolvedValue([]);
    mocks.links.mockResolvedValue([]);
  });

  it('rejects anonymous calls before querying assets or inspection values', async () => {
    mocks.session.mockReturnValue(null);
    const response = await get();
    expect(response.status).toBe(401);
    expect(mocks.asset).not.toHaveBeenCalled();
  });

  it('rejects malformed machine/state inputs before any DB read', async () => {
    const response = await get('asset-1', 'unsafe');
    expect(response.status).toBe(400);
    expect(mocks.asset).not.toHaveBeenCalled();
  });

  it('requires access to the machine plant, not just a valid machine ID', async () => {
    mocks.plantAccess.mockReturnValue(false);
    const response = await get();
    expect(response.status).toBe(403);
    expect(mocks.tasks).not.toHaveBeenCalled();
    expect(mocks.points).not.toHaveBeenCalled();
  });

  it('generates a running checklist with real task/part/measurement provenance', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.body.data.machine.assetTag).toBe('C314');
    expect(response.body.data.equipmentState).toBe('running');
    expect(response.body.data.groups[0].component.componentCode).toBe('C314-21-02');
    expect(response.body.data.groups[0].tasks[0].pmTask.description).toBe('Measure bearing vibration');
    expect(response.body.data.groups[0].points[0].normalRange).toContain('4.5');
    expect(mocks.tasks).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        assetId: 'asset-1', isActive: true, activityMode: 'inspection',
        equipmentState: { in: ['running'] },
      }),
      take: 1501,
    }));
    expect(mocks.points).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ componentId: { in: ['bearing-1'] }, isActive: true }),
    }));
  });

  it('retains same-plant links outside the visible operating state so fallback cannot misattribute a checkpoint', async () => {
    mocks.links.mockResolvedValue([{pmTaskId:'standstill-task',inspectionPointId:'vib',pmTask:{plantId:'plant-1'}}]);
    const response=await get();
    expect(response.status).toBe(200);
    expect(mocks.links).toHaveBeenCalledWith(expect.objectContaining({
      where:{inspectionPointId:{in:['vib']}},
      take:15001,
    }));
    expect(response.body.data.explicitTaskPointLinks).toEqual([{pmTaskId:'standstill-task',inspectionPointId:'vib'}]);
    expect(missingInspectionTaskMappings(response.body.data.groups,response.body.data.explicitTaskPointLinks))
      .toMatchObject({partCount:1,taskCount:1});
  });
  it('marks an unmapped part shared by another operating-state task without exposing its task details', async () => {
    // First query returns the selected state; second checks registered part ownership across states.
    const visible = await mocks.tasks();
    mocks.tasks.mockClear();
    mocks.tasks.mockResolvedValueOnce(visible).mockResolvedValueOnce([
      {componentId:'bearing-1',pmTaskId:'pm-1'},
      {componentId:'bearing-1',pmTaskId:'standstill-only'},
    ]);
    const response=await get();
    expect(response.status).toBe(200);
    expect(response.body.data.groups[0].requiresExplicitTaskMapping).toBe(true);
    expect(missingInspectionTaskMappings(response.body.data.groups,response.body.data.explicitTaskPointLinks).taskCount).toBe(1);
    expect(JSON.stringify(response.body)).not.toContain('standstill-only');
    expect(mocks.tasks).toHaveBeenCalledWith(expect.objectContaining({
      where:expect.objectContaining({
        componentId:{in:['bearing-1']},
        equipmentState:{in:['running','standstill','stopped']},
        pmTask:{is:{isActive:true,plantId:'plant-1'}},
      }),
      take:15001,
    }));
  });
  it('fails closed without exposing foreign-plant mapping identifiers', async () => {
    mocks.links.mockResolvedValue([{pmTaskId:'foreign-task',inspectionPointId:'vib',pmTask:{plantId:'plant-2'}}]);
    const response=await get();
    expect(response.status).toBe(422);
    expect(response.body.error).toMatch(/inconsistent plant/);
    expect(JSON.stringify(response.body)).not.toContain('foreign-task');
    expect(JSON.stringify(response.body)).not.toContain('plant-2');
  });
  it('refuses incomplete link lists when the safe mapping bound is exceeded', async () => {
    mocks.links.mockResolvedValue(Array.from({length:15001},(_,i)=>({
      pmTaskId:'task-'+i,inspectionPointId:'vib',pmTask:{plantId:'plant-1'},
    })));
    const response=await get();
    expect(response.status).toBe(422);
    expect(response.body.error).toMatch(/Too many task\/checkpoint mappings/);
  });
  it('normalizes the legacy stopped mode into standstill', async () => {
    mocks.tasks.mockResolvedValueOnce([{
      id: 'assgn-2', componentId: null, component: null,
      pmTask: { id: 'pm-2', taskNumber: 2, description: 'General safety guards', taskType: 'inspect' },
      pmType: 'tbm', basis: 'calendar', nextDueDate: null, nextDueReading: null, equipmentState: 'stopped',
    }]);
    const response = await get('asset-1', 'standstill');
    expect(response.status).toBe(200);
    expect(response.body.data.generalTasks[0].equipmentState).toBe('standstill');
    expect(response.body.data.unconfiguredTasks).toBe(1);
    expect(mocks.tasks).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ equipmentState: { in: ['standstill', 'stopped'] } }),
    }));
    expect(mocks.points).not.toHaveBeenCalled();
  });

  it('does not silently return an incomplete list when too many tasks exist', async () => {
    mocks.tasks.mockResolvedValueOnce(Array.from({ length: 1501 }, (_, i) => ({ id: String(i) })));
    const response = await get();
    expect(response.status).toBe(422);
    expect(mocks.points).not.toHaveBeenCalled();
  });

  it('does not claim a part that is registered to a different machine', async () => {
    mocks.tasks.mockResolvedValueOnce([{
      id: 'assgn-3', componentId: 'other-part',
      component: { id: 'other-part', assetId: 'other-machine', name: 'Other plant part', componentCode: 'OTHER-01', componentType: 'part' },
      pmTask: { id: 'pm-3', taskNumber: 2, description: 'Inspect', taskType: 'inspect' },
      pmType: 'tbm', basis: 'calendar', nextDueDate: null, nextDueReading: null, equipmentState: 'running',
    }]);
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.body.data.generalTasks[0].component).toBeNull();
    expect(response.body.data.groups).toHaveLength(0);
    expect(mocks.points).not.toHaveBeenCalled();
  });
});
