import { test, expect } from '@playwright/test';
import { db } from '../../src/lib/db';
import {
  apiCall, apiCallWithPlant, assignWO, closeWO, completeWO, getToken, logTime,
  lookupAssetId, lookupPlantId, lookupUserByKey, startWO, verifyWO,
} from './helpers/api';

test('UAT-21: task-level PM generation advances recurrence only at verified planner closeout', async () => {
  const suffix = Date.now().toString().slice(-7);
  const scheduleTitle = `UAT Task-Level Generation ${suffix}`;
  const componentCode = `UAT-TASKGEN-${suffix}`;
  const meterName = `UAT TaskGen Hours ${suffix}`;
  const conditionMetric = `uat_vibration_${suffix}`;
  const plannerToken = await getToken('planner');
  const plannerId = await lookupUserByKey(plannerToken, 'planner');
  const technicianToken = await getToken('tech_single');
  const supervisorToken = await getToken('supervisor');
  const technicianId = await lookupUserByKey(plannerToken, 'tech_single');
  const supervisorId = await lookupUserByKey(plannerToken, 'supervisor');
  const assetId = await lookupAssetId(plannerToken, 'UAT-PUMP-001');
  const plantId = await lookupPlantId(plannerToken, 'PLANT-A');
  const generatedWoIds: string[] = [];
  let componentId = '';
  let scheduleId = '';

  try {
    const componentCreate = await apiCall(plannerToken, 'POST', '/api/component-registry', {
      componentCode,
      name: `UAT Task Generation Bearing ${suffix}`,
      componentType: 'part',
      assetId,
      criticality: 'high',
      operatingHours: 1000,
    });
    expect(componentCreate.status).toBe(201);
    componentId = String(componentCreate.data.data?.id || '');
    expect(componentId).toBeTruthy();

    const taskSpecs = [
      { key: 'tbm', description: `Inspect task-generation bearing ${suffix}`, taskType: 'mechanical' },
      { key: 'ubm', description: `Lubricate task-generation bearing ${suffix}`, taskType: 'lubrication' },
      { key: 'cbm', description: `Investigate task-generation vibration ${suffix}`, taskType: 'electrical' },
      { key: 'skip', description: `Deferred task-generation inspection ${suffix}`, taskType: 'mechanical' },
      { key: 'future', description: `Future task-generation inspection ${suffix}`, taskType: 'mechanical' },
    ] as const;
    const taskIds = new Map<string, string>();
    for (const spec of taskSpecs) {
      const created = await apiCallWithPlant(plannerToken, 'POST', '/api/pm-tasks', plantId, {
        description: spec.description,
        taskType: spec.taskType,
      });
      expect(created.status).toBe(201);
      taskIds.set(spec.key, String(created.data.data?.id || ''));
      expect(taskIds.get(spec.key)).toBeTruthy();
    }

    // Keep all sensor observations unambiguously before checklist completion.
    // UBM recurrence intentionally baselines from the latest authoritative meter
    // reading at or before task completion, so future-dated fixture readings would
    // correctly be excluded by the closeout service.
    const baseTime = Date.now() - 60_000;
    await db.meterReading.create({
      data: {
        readingNumber: `UAT-TASKGEN-METER-${suffix}-0`,
        assetId,
        plantId,
        meterName,
        value: 1000,
        unit: 'hours',
        readingDate: new Date(baseTime),
        notes: 'UAT-21 baseline before task-level schedule creation',
        readById: plannerId,
      },
    });
    await db.componentConditionReading.create({
      data: {
        componentId,
        parameterKey: conditionMetric,
        value: 4,
        unit: 'mm/s',
        source: 'manual',
        recordedAt: new Date(baseTime),
        recordedById: plannerId,
      },
    });

    const dueDate = new Date(baseTime - 60_000).toISOString();
    const futureDate = new Date(baseTime + 30 * 24 * 60 * 60 * 1000).toISOString();
    const createSchedule = await apiCall(plannerToken, 'POST', '/api/pm-schedules', {
      title: scheduleTitle,
      assetId,
      componentId,
      priority: 'high',
      autoGenerateWO: true,
      scheduledTasks: [
        {
          pmTaskId: taskIds.get('tbm'), sortOrder: 0, maintenanceMode: 'tbm', equipmentState: 'stopped',
          estimatedMinutes: 30, leadDays: 0, frequencyInterval: 1, frequencyUnit: 'days', nextDueDate: dueDate,
        },
        {
          pmTaskId: taskIds.get('ubm'), sortOrder: 1, maintenanceMode: 'ubm', equipmentState: 'stopped',
          estimatedMinutes: 20, leadDays: 0, frequencyInterval: 100, frequencyUnit: 'hours', meterName,
        },
        {
          pmTaskId: taskIds.get('cbm'), sortOrder: 2, maintenanceMode: 'cbm', equipmentState: 'running',
          estimatedMinutes: 15, leadDays: 0, conditionSourceType: 'component_condition',
          conditionSourceId: componentId, conditionMetric, conditionOperator: '>=', conditionThreshold: 5,
        },
        {
          pmTaskId: taskIds.get('skip'), sortOrder: 3, maintenanceMode: 'tbm', equipmentState: 'stopped',
          estimatedMinutes: 10, leadDays: 0, frequencyInterval: 7, frequencyUnit: 'days', nextDueDate: dueDate,
        },
        {
          pmTaskId: taskIds.get('future'), sortOrder: 4, maintenanceMode: 'tbm', equipmentState: 'stopped',
          estimatedMinutes: 10, leadDays: 0, frequencyInterval: 30, frequencyUnit: 'days', nextDueDate: futureDate,
        },
      ],
    });
    expect(createSchedule.status).toBe(201);
    scheduleId = String(createSchedule.data.data?.id || '');
    expect(scheduleId).toBeTruthy();
    expect(createSchedule.data.data?.autoGenerateWO).toBe(true);

    const before = await db.pmSchedule.findUnique({
      where: { id: scheduleId },
      include: { tasks: { include: { pmTask: true }, orderBy: { sortOrder: 'asc' } } },
    });
    expect(before?.tasks).toHaveLength(5);
    const scheduledByMaster = new Map((before?.tasks || []).map((task) => [task.pmTaskId, task]));
    const tbmTask = scheduledByMaster.get(taskIds.get('tbm')!);
    const ubmTask = scheduledByMaster.get(taskIds.get('ubm')!);
    const cbmTask = scheduledByMaster.get(taskIds.get('cbm')!);
    const skippedTask = scheduledByMaster.get(taskIds.get('skip')!);
    const futureTask = scheduledByMaster.get(taskIds.get('future')!);
    expect(tbmTask?.id).toBeTruthy();
    expect(ubmTask?.id).toBeTruthy();
    expect(cbmTask?.id).toBeTruthy();
    expect(skippedTask?.id).toBeTruthy();
    expect(futureTask?.id).toBeTruthy();
    expect(Number(ubmTask?.nextDueReading)).toBe(1100);


    await db.meterReading.create({
      data: {
        readingNumber: `UAT-TASKGEN-METER-${suffix}-1`,
        assetId,
        plantId,
        meterName,
        value: 1100,
        unit: 'hours',
        readingDate: new Date(baseTime + 1000),
        previousValue: 1000,
        consumption: 100,
        notes: 'UAT-21 reaches the task-level UBM threshold',
        readById: plannerId,
      },
    });
    await db.componentConditionReading.create({
      data: {
        componentId,
        parameterKey: conditionMetric,
        value: 6,
        unit: 'mm/s',
        source: 'manual',
        recordedAt: new Date(baseTime + 2000),
        recordedById: plannerId,
      },
    });

    const first = await apiCall(plannerToken, 'POST', '/api/pm-schedules/check-due', {});
    expect(first.status).toBe(200);
    const engine = first.data.data?.engines?.scheduledTasks;
    expect(engine).toBeTruthy();
    const generated = (engine.results as any[]).filter((row) => row.scheduleId === scheduleId && row.skipped === false);
    expect(generated).toHaveLength(2);

    const stopped = generated.find((row) => row.equipmentState === 'stopped');
    const running = generated.find((row) => row.equipmentState === 'running');
    expect(stopped?.workOrderId).toBeTruthy();
    expect(running?.workOrderId).toBeTruthy();
    expect(new Set(stopped.scheduledTaskIds)).toEqual(new Set([tbmTask!.id, ubmTask!.id, skippedTask!.id]));
    expect(new Set(running.scheduledTaskIds)).toEqual(new Set([cbmTask!.id]));
    expect([...stopped.scheduledTaskIds, ...running.scheduledTaskIds]).not.toContain(futureTask!.id);
    generatedWoIds.push(String(stopped.workOrderId), String(running.workOrderId));

    for (const row of generated) {
      const wo = await apiCall(plannerToken, 'GET', `/api/work-orders/${row.workOrderId}`);
      expect(wo.status).toBe(200);
      expect(wo.data.data.type).toBe('preventive');
      expect(wo.data.data.pmSchedule?.id ?? wo.data.data.pmScheduleId).toBe(scheduleId);
      expect((wo.data.data.workOrderComponents as any[] | undefined)?.some((link) => link.componentRegistry?.id === componentId)).toBe(true);

      const checklist = await apiCall(plannerToken, 'GET', `/api/work-orders/${row.workOrderId}/tasks`);
      expect(checklist.status).toBe(200);
      expect(checklist.data.meta?.source).toBe('existing');
      const rows = checklist.data.data as any[];
      expect(rows).toHaveLength(row.scheduledTaskIds.length);
      expect(new Set(rows.map((task) => task.pmScheduleTaskId))).toEqual(new Set(row.scheduledTaskIds));
      for (const task of rows) {
        expect(task.pmDueCycleKey).toBeTruthy();
        const snapshot = JSON.parse(task.pmPlanningSnapshot || '{}');
        expect(snapshot.pmScheduleTaskId).toBe(task.pmScheduleTaskId);
        expect(snapshot.pmTaskId).toBeTruthy();
        expect(snapshot.due?.cycleKey).toBe(task.pmDueCycleKey);
        expect(['check', 'lubricate']).toContain(task.taskType);
      }
    }

    const second = await apiCall(plannerToken, 'POST', '/api/pm-schedules/check-due', {});
    expect(second.status).toBe(200);
    const secondRows = (second.data.data?.engines?.scheduledTasks?.results as any[] | undefined) || [];
    expect(secondRows.some((row) => row.scheduleId === scheduleId && row.skipped === false)).toBe(false);
    expect(await db.workOrder.count({ where: { pmScheduleId: scheduleId, type: 'preventive', status: { not: 'cancelled' } } })).toBe(2);

    const beforeById = new Map((before?.tasks || []).map((task) => [task.id, task]));
    const preClose = await db.pmSchedule.findUnique({
      where: { id: scheduleId },
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });
    for (const task of preClose?.tasks || []) {
      const prior = beforeById.get(task.id)!;
      expect(task.lastCompletedAt?.toISOString() || null).toBe(prior.lastCompletedAt?.toISOString() || null);
      expect(task.nextDueDate?.toISOString() || null).toBe(prior.nextDueDate?.toISOString() || null);
      expect(task.nextDueReading ?? null).toBe(prior.nextDueReading ?? null);
    }

    for (const row of generated) {
      const woId = String(row.workOrderId);
      await assignWO(plannerToken, woId, {
        assignedTo: technicianId,
        assignedSupervisorId: supervisorId,
        teamLeaderId: technicianId,
        teamMembers: [{ userId: technicianId, role: 'team_leader' }],
      });
      await startWO(technicianToken, woId);

      const checklist = await apiCall(technicianToken, 'GET', `/api/work-orders/${woId}/tasks`);
      expect(checklist.status).toBe(200);
      for (const task of checklist.data.data as any[]) {
        const shouldSkip = task.pmScheduleTaskId === skippedTask!.id;
        const update = await apiCall(technicianToken, 'PATCH', `/api/work-orders/${woId}/tasks/${task.id}`, {
          status: shouldSkip ? 'skipped' : 'completed',
          ...(shouldSkip ? { notes: 'UAT-21 deliberate deferral to prove skipped-cycle regeneration' } : {}),
        });
        expect(update.status).toBe(200);
      }

      const stop = await apiCall(technicianToken, 'POST', `/api/work-orders/${woId}/time-logs/stop`, {});
      expect(stop.status).toBe(200);
      await logTime(technicianToken, woId, { action: 'start', manualHours: 0.5, notes: 'UAT-21 PM execution labor' });
      await completeWO(technicianToken, woId, 'UAT-21 task-level PM work completed.');
      await verifyWO(supervisorToken, woId, 5);
      if (row.equipmentState === 'stopped') {
        const forward = await apiCallWithPlant(plannerToken, 'GET', '/api/pm-assignments/forward-plan?plantId='+encodeURIComponent(plantId), plantId);
        expect(forward.status, JSON.stringify(forward.data)).toBe(200);
        const forecast = forward.data.data.items.find((item:{id:string}) => item.id === tbmTask!.id);
        expect(forecast?.openWorkOrder).toMatchObject({id:woId,status:'verified'});
      }
      await closeWO(plannerToken, woId);
    }

    const closed = await db.pmSchedule.findUnique({
      where: { id: scheduleId },
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });
    const closedById = new Map((closed?.tasks || []).map((task) => [task.id, task]));
    expect(closed?.lastCompletedDate?.toISOString() || null).toBe(before?.lastCompletedDate?.toISOString() || null);
    expect(closed?.nextDueDate?.toISOString() || null).toBe(before?.nextDueDate?.toISOString() || null);
    expect(closedById.get(tbmTask!.id)?.lastCompletedAt).toBeTruthy();
    expect(closedById.get(tbmTask!.id)?.nextDueDate?.getTime()).toBeGreaterThan(tbmTask!.nextDueDate!.getTime());
    expect(closedById.get(ubmTask!.id)?.lastCompletedAt).toBeTruthy();
    expect(Number(closedById.get(ubmTask!.id)?.nextDueReading)).toBe(1200);
    expect(closedById.get(cbmTask!.id)?.lastCompletedAt).toBeTruthy();
    expect(closedById.get(skippedTask!.id)?.lastCompletedAt).toBeNull();
    expect(closedById.get(skippedTask!.id)?.nextDueDate?.toISOString()).toBe(skippedTask!.nextDueDate?.toISOString());

    const forwardAfter = await apiCallWithPlant(plannerToken, 'GET', '/api/pm-assignments/forward-plan?plantId='+encodeURIComponent(plantId), plantId);
    expect(forwardAfter.status, JSON.stringify(forwardAfter.data)).toBe(200);
    for (const id of [tbmTask!.id, ubmTask!.id]) {
      const item = forwardAfter.data.data.items.find((candidate:{id:string})=>candidate.id===id);
      expect(item?.openWorkOrder).toBeNull();
    }

    const postClose = await apiCall(plannerToken, 'POST', '/api/pm-schedules/check-due', {});
    expect(postClose.status).toBe(200);
    const postCloseRows = (postClose.data.data?.engines?.scheduledTasks?.results as any[] | undefined) || [];
    const regenerated = postCloseRows.filter((row) => row.scheduleId === scheduleId && row.skipped === false);
    expect(regenerated).toHaveLength(1);
    expect(regenerated[0].equipmentState).toBe('stopped');
    expect(regenerated[0].scheduledTaskIds).toEqual([skippedTask!.id]);
    generatedWoIds.push(String(regenerated[0].workOrderId));

    const after = await db.pmSchedule.findUnique({
      where: { id: scheduleId },
      include: { tasks: { orderBy: { sortOrder: 'asc' } } },
    });
    const afterById = new Map((after?.tasks || []).map((task) => [task.id, task]));
    expect(afterById.get(tbmTask!.id)?.lastCompletedAt?.toISOString()).toBe(closedById.get(tbmTask!.id)?.lastCompletedAt?.toISOString());
    expect(afterById.get(tbmTask!.id)?.nextDueDate?.toISOString()).toBe(closedById.get(tbmTask!.id)?.nextDueDate?.toISOString());
    expect(afterById.get(ubmTask!.id)?.nextDueReading).toBe(closedById.get(ubmTask!.id)?.nextDueReading);
    expect(afterById.get(cbmTask!.id)?.lastCompletedAt?.toISOString()).toBe(closedById.get(cbmTask!.id)?.lastCompletedAt?.toISOString());
    expect(afterById.get(skippedTask!.id)?.lastCompletedAt).toBeNull();
    expect(afterById.get(skippedTask!.id)?.lastGeneratedCycleKey).toBeTruthy();
    expect(afterById.get(futureTask!.id)?.lastGeneratedCycleKey).toBeNull();
  } finally {
    if (scheduleId) {
      await db.pmSchedule.update({ where: { id: scheduleId }, data: { autoGenerateWO: false } }).catch(() => undefined);
    }
    for (const woId of generatedWoIds) {
      await apiCall(plannerToken, 'POST', `/api/work-orders/${woId}/cancel`, {
        reason: 'UAT-21 cleanup after task-level generation verification',
      }).catch(() => undefined);
    }
    if (componentId) {
      await db.componentConditionReading.deleteMany({ where: { componentId, parameterKey: conditionMetric } }).catch(() => undefined);
    }
    await db.meterReading.deleteMany({ where: { assetId, meterName } }).catch(() => undefined);
  }
});

