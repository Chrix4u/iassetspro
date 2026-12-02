import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPmAssignment, createPmAssignmentBatch, normalizePmAssignmentInput } from '@/services/pm/pmAssignment.service';

const tx = {
  asset: { findUnique: vi.fn() },
  componentRegistry: { findUnique: vi.fn() },
  pmTask: { findUnique: vi.fn() },
  assetMeter: { findUnique: vi.fn() },
  pmScheduleTask: { create: vi.fn() },
};

const base = {
  assetId: 'asset-1', componentId: 'component-1', pmTaskId: 'task-1', pmType: 'tbm', activityMode: 'inspection',
  inspectionType: 'standstill', basis: 'calendar', value: 30, unit: 'days',
  nextDueDate: '2026-11-26', estimatedMinutes: 20, leadDays: 2,
};

describe('direct PM assignment service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.asset.findUnique.mockResolvedValue({ id: 'asset-1', plantId: 'plant-1' });
    tx.componentRegistry.findUnique.mockImplementation(async ({ where }) => ({ id: where.id, assetId: 'asset-1', componentType: 'part' }));
    tx.pmTask.findUnique.mockResolvedValue({ id: 'task-1', plantId: 'plant-1', isActive: true });
    tx.assetMeter.findUnique.mockResolvedValue({ id: 'meter-1', assetId: 'asset-1', name: 'Running Hours', unit: 'h', currentValue: 3240, lastReadingAt: new Date('2026-11-16T10:00:00Z'), isActive: true });
    tx.pmScheduleTask.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'assignment-1', ...data }));
  });

  it('normalizes legacy stopped as Standstill and accepts all meeting PM types', () => {
    expect(normalizePmAssignmentInput({ ...base, inspectionType: 'stopped' })).toEqual(expect.objectContaining({ ok: true, value: expect.objectContaining({ inspectionType: 'standstill' }) }));
    for (const pmType of ['tbm', 'ubm', 'cbm', 'fbm']) {
      const candidate = pmType === 'ubm'
        ? { ...base, pmType, basis: 'meter', assetMeterId: 'meter-1', nextDueDate: null }
        : pmType === 'tbm'
          ? { ...base, pmType }
          : { ...base, pmType, basis: null, value: null, unit: null, nextDueDate: null };
      expect(normalizePmAssignmentInput(candidate).ok, pmType).toBe(true);
    }
  });

  it('creates a part-level TBM assignment without a schedule container', async () => {
    await createPmAssignment(tx as never, { plantId: 'plant-1', actorId: 'planner-1', input: base });
    expect(tx.pmScheduleTask.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      scheduleId: null, assetId: 'asset-1', componentId: 'component-1', pmTaskId: 'task-1',
      pmType: 'tbm', maintenanceMode: 'tbm', activityMode: 'inspection', equipmentState: 'standstill',
      basis: 'calendar', frequencyInterval: 30, frequencyUnit: 'days',
    }) });
  });

  it('creates an exact component-targeted assignment only when component belongs to machine', async () => {
    await createPmAssignment(tx as never, { plantId: 'plant-1', actorId: 'planner-1', input: { ...base, componentId: 'component-1' } });
    expect(tx.pmScheduleTask.create).toHaveBeenCalledWith({ data: expect.objectContaining({ componentId: 'component-1' }) });

    tx.componentRegistry.findUnique.mockResolvedValueOnce({ id: 'component-x', assetId: 'asset-other', componentType: 'part' });
    await expect(createPmAssignment(tx as never, { plantId: 'plant-1', actorId: 'planner-1', input: { ...base, componentId: 'component-x' } }))
      .rejects.toThrow(/component.*asset|machine/i);
  });

  it('derives UBM meter name, unit and next threshold from the assigned asset meter', async () => {
    await createPmAssignment(tx as never, {
      plantId: 'plant-1', actorId: 'planner-1',
      input: { ...base, pmType: 'ubm', basis: 'meter', assetMeterId: 'meter-1', value: 500, unit: null, nextDueDate: null },
    });
    expect(tx.pmScheduleTask.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      assetMeterId: 'meter-1', maintenanceMode: 'ubm', basis: 'meter', meterName: 'Running Hours',
      frequencyUnit: 'h', frequencyInterval: 500, nextDueReading: 3740,
    }) });
  });

  it('creates repeated Task Library identities atomically for one selected asset/component target', async () => {
    const batchTx = {
      ...tx,
      auditLog: { create: vi.fn() },
    };
    let sequence = 0;
    batchTx.pmScheduleTask.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: `assignment-${++sequence}`, ...data }));
    const host = {
      $transaction: vi.fn(async (callback: (transaction: typeof batchTx) => Promise<unknown>) => callback(batchTx)),
    };

    const result = await createPmAssignmentBatch(host as never, {
      plantId: 'plant-1',
      actorId: 'planner-1',
      assetId: 'asset-1',
      componentId: 'component-1',
      assignments: [
        { ...base, assetId: 'asset-other', componentId: 'component-other', pmTaskId: 'task-1', value: 30 },
        { ...base, assetId: 'asset-other', componentId: 'component-other', pmTaskId: 'task-1', value: 90 },
      ],
    });

    expect(host.$transaction).toHaveBeenCalledTimes(1);
    expect(result).toHaveLength(2);
    expect(batchTx.pmScheduleTask.create).toHaveBeenCalledTimes(2);
    expect(batchTx.pmScheduleTask.create.mock.calls[0][0].data).toEqual(expect.objectContaining({ assetId: 'asset-1', componentId: 'component-1', pmTaskId: 'task-1', frequencyInterval: 30 }));
    expect(batchTx.pmScheduleTask.create.mock.calls[1][0].data).toEqual(expect.objectContaining({ assetId: 'asset-1', componentId: 'component-1', pmTaskId: 'task-1', frequencyInterval: 90 }));
    expect(batchTx.auditLog.create).toHaveBeenCalledTimes(2);
  });

  it('rejects a meter whose opening value was never observed; allows an explicitly recorded zero', async () => {
    const data = { ...base, pmType: 'ubm', basis: 'meter',
      assetMeterId: 'meter-1', value: 500, unit: null, nextDueDate: null };
    tx.assetMeter.findUnique.mockResolvedValueOnce({
      id: 'meter-1', assetId: 'asset-1', name: 'Run Hours', unit: 'hours',
      currentValue: 0, isActive: true, lastReadingAt: null,
    });
    await expect(createPmAssignment(tx as never, {
      plantId: 'plant-1', actorId: 'planner-1', input: data,
    })).rejects.toThrow(/observed opening meter reading/i);
    expect(tx.pmScheduleTask.create).not.toHaveBeenCalled();
    tx.assetMeter.findUnique.mockResolvedValueOnce({
      id: 'meter-1', assetId: 'asset-1', name: 'Run Hours', unit: 'hours',
      currentValue: 0, isActive: true, lastReadingAt: new Date('2026-11-16T10:00:00Z'),
    });
    await createPmAssignment(tx as never, { plantId: 'plant-1', actorId: 'planner-1', input: data });
    expect(tx.pmScheduleTask.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ meterName: 'Run Hours', nextDueReading: 500 }),
    });
  });

  it('does not allow a PM planner to bind a different component meter to this target', async () => {
    tx.assetMeter.findUnique.mockResolvedValue({
      id: 'meter-1', assetId: 'asset-1', componentId: 'motor-1',
      name: 'Motor running hours', unit: 'hours', currentValue: 1200, isActive: true,
    });
    await expect(createPmAssignment(tx as never, {
      plantId: 'plant-1', actorId: 'planner-1',
      input: { ...base, componentId: 'bearing-1', pmType: 'ubm',
        basis: 'meter', assetMeterId: 'meter-1', value: 500, unit: null, nextDueDate: null },
    })).rejects.toThrow(/part meter.*target component/i);
    expect(tx.pmScheduleTask.create).not.toHaveBeenCalled();
  });

  it('rejects a meter assigned to another machine', async () => {
    tx.assetMeter.findUnique.mockResolvedValueOnce({ id: 'meter-x', assetId: 'asset-other', name: 'Hours', unit: 'h', currentValue: 100, isActive: true });
    await expect(createPmAssignment(tx as never, {
      plantId: 'plant-1', actorId: 'planner-1',
      input: { ...base, pmType: 'ubm', basis: 'meter', assetMeterId: 'meter-x', value: 100, unit: null, nextDueDate: null },
    })).rejects.toThrow(/meter.*asset|machine/i);
  });
});
