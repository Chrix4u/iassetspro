import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getUnavailableOperationalModules } from '@/lib/module-access.server';
import { isPmPartTarget } from '@/lib/maintenance-target-policy';
import { canAccessPlantStrict, getPlantScope } from '@/lib/plant-scope';
import { currentPmForwardCycleKey, type PmForwardTask, type PmForwardBasis } from '@/lib/pm-forward-capacity';

const MAX_TASKS = 10000;
const MAX_LINKED_EXECUTIONS = 30000;
// A verified WO still owns its due cycle until the planner formally closes it.
const CLOSED_WO_STATUSES = ['closed', 'cancelled'];

/**
 * Read-only, plant-isolated, company-wide PM demand feed. Calendar and Meter
 * are the only selectable frequency modes. No speculative meter due dates.
 * The client calculates its explicit staffing scenario; this API never
 * claims an operator/technician is available.
 */
export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return NextResponse.json({
      success: false, error: 'Not authenticated',
    }, { status: 401 });
    if (!isAdmin(session) && ![
      'pm_schedules.view', 'pm_schedules.create', 'pm_schedules.update',
      'pm_analytics.view',
    ].some((permission) => hasPermission(session, permission))) {
      return NextResponse.json({ success: false, error: 'Insufficient PM planning permission' }, { status: 403 });
    }
    if ((await getUnavailableOperationalModules(['pm_schedules', 'assets'])).length) return NextResponse.json({ success: false, error: 'PM planning modules unavailable' }, { status: 403 });
    const scope = await getPlantScope(request, session);
    if (scope.denyAccess) return NextResponse.json({
      success: false, error: 'Plant access denied',
    }, { status: 403 });
    const plantId = new URL(request.url).searchParams.get('plantId')?.trim() || '';
    if (plantId && (plantId.length > 120 || !canAccessPlantStrict(scope, plantId))) {
      return NextResponse.json({ success: false, error: 'Plant access denied' }, { status: 403 });
    }
    const assetWhere: Prisma.AssetWhereInput = plantId
      ? { plantId }
      : scope.isSystemWide
        ? {}
        : { plantId: { in: scope.isScoped && scope.plantId
          ? [scope.plantId] : scope.accessiblePlantIds } };
    const now = new Date();
    const assignments = await db.pmScheduleTask.findMany({
      where: {
        isActive: true,
        asset: { is: assetWhere },
        pmTask: { is: { isActive: true } },
        OR: [{ scheduleId: null }, { schedule: { is: { isActive: true } } }],
      },
      select: {
        id: true, assetId: true, componentId: true, pmType: true,
        basis: true, activityMode: true, equipmentState: true,
        estimatedMinutes: true, nextDueDate: true, nextDueReading: true,
        lastGeneratedCycleKey: true, recurrenceBasis: true,
        recurrenceAnchorDate: true, frequencyInterval: true, frequencyUnit: true, meterName: true,
        asset: { select: {
          name: true, assetTag: true, plantId: true, criticality: true, status: true,
          plant: { select: { name: true } },
        } },
        component: { select: { id: true, assetId: true, componentType: true, lifecycleStatus: true, name: true, componentCode: true } },
        pmTask: { select: { plantId: true, taskNumber: true, description: true } },
        assetMeter: { select: {
          assetId: true, componentId: true, currentValue: true, name: true, unit: true, lastReadingAt: true, isActive: true,
        } },
      },
      orderBy: [{ assetId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      take: MAX_TASKS + 1,
    });
    if (assignments.length > MAX_TASKS) {
      return NextResponse.json({
        success: false,
        error: 'The plant-wide PM register exceeds 10,000 active tasks. Select one plant to create a complete, non-truncated forecast.',
      }, { status: 422 });
    }
    // Query only task-executions belonging to the already plant-scoped assignments.
    // Match the CURRENT due-cycle key, never an old work order from a previous cycle.
    const executions = assignments.length
      ? await db.workOrderTaskExecution.findMany({
        where: {
          pmScheduleTaskId: { in: assignments.map((row) => row.id) },
          workOrder: { is: { type: 'preventive', status: { notIn: CLOSED_WO_STATUSES }, ...(plantId ? {plantId} : scope.isSystemWide ? {} : {plantId:{in:scope.isScoped && scope.plantId ? [scope.plantId] : scope.accessiblePlantIds}}) } },
        },
        select: {
          pmScheduleTaskId: true, pmDueCycleKey: true,
          workOrder: { select: { id: true, woNumber: true, status: true, plantId: true, assetId: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: MAX_LINKED_EXECUTIONS + 1,
      })
      : [];
    if (executions.length > MAX_LINKED_EXECUTIONS) {
      return NextResponse.json({
        success: false,
        error: 'Too many open PM work-order links for a complete plan. Narrow the register to one plant.',
      }, { status: 422 });
    }
    const executionMap = new Map<string, (typeof executions)[number]>();
    const keys = new Map(assignments.map((row) => {
      const cycle = currentPmForwardCycleKey(row);
      return [row.id, {
        // Recalculate the current configured due cycle; an old generated key
        // may still be stored after closeout or a legitimate schedule change.
        cycle: cycle && row.lastGeneratedCycleKey === cycle ? cycle : null,
        assetId: row.assetId,
        plantId: row.asset.plantId,
      }] as const;
    }));
    for (const execution of executions) {
      if (!execution.pmScheduleTaskId) continue;
      const task = keys.get(execution.pmScheduleTaskId);
      if (!task) continue;
      // A wrongly linked cross-plant work order must never be exposed in
      // another plant's planning view, even if the PM task itself is visible.
      if (!execution.workOrder.plantId || task.plantId !== execution.workOrder.plantId
        || CLOSED_WO_STATUSES.includes(execution.workOrder.status)) continue;
      if (task.assetId !== execution.workOrder.assetId || !task.cycle || execution.pmDueCycleKey !== task.cycle) continue;
      if (!executionMap.has(execution.pmScheduleTaskId)) {
        executionMap.set(execution.pmScheduleTaskId, execution);
      }
    }
    const items: PmForwardTask[] = assignments.map((row) => {
      const validTarget = isPmPartTarget(row.assetId, row.component) && row.component?.id === row.componentId && row.pmTask.plantId === row.asset.plantId;
      const basis: PmForwardBasis = !validTarget ? 'legacy_review' : row.basis === 'calendar' ? 'calendar'
        : row.basis === 'meter' ? 'meter' : 'legacy_review';
      const execution = validTarget ? executionMap.get(row.id) : undefined;
      const meter = row.assetMeter;
      const validMeter = basis === 'meter' && meter?.isActive === true && meter.assetId === row.assetId && (!meter.componentId || meter.componentId === row.componentId) && meter.name === row.meterName && meter.unit === row.frequencyUnit && meter.lastReadingAt && Number.isFinite(meter.lastReadingAt.getTime()) && meter.lastReadingAt <= now && Number.isFinite(meter.currentValue);
      const reading = validMeter ? meter.currentValue : null;
      return {
        id: row.id, assetId: row.assetId, assetName: row.asset.name,
        assetCode: row.asset.assetTag, assetCriticality: row.asset.criticality,
        assetStatus: row.asset.status,
        plantId: row.asset.plantId, plantName: row.asset.plant.name,
        componentId: row.componentId, componentName: validTarget ? row.component?.name || null : null,
        componentCode: validTarget ? row.component?.componentCode || null : null,
        taskNumber: row.pmTask.plantId === row.asset.plantId ? row.pmTask.taskNumber : 0, description: row.pmTask.plantId === row.asset.plantId ? row.pmTask.description : 'Task ownership requires review',
        activityMode: row.activityMode, equipmentState: row.equipmentState,
        basis, dueAt: row.nextDueDate?.toISOString() || null,
        recurrenceBasis: row.recurrenceBasis,
        recurrenceAnchorDate: row.recurrenceAnchorDate?.toISOString() || null,
        frequencyInterval: row.frequencyInterval, frequencyUnit: row.frequencyUnit,
        nextDueReading: row.nextDueReading,
        meterValue: Number.isFinite(reading) ? reading : null,
        meterUnit: validMeter ? meter.unit : null,
        meterName: validMeter ? meter.name : null,
        meterLastReadingAt: validMeter ? meter.lastReadingAt!.toISOString() : null,
        estimatedMinutes: row.estimatedMinutes,
        openWorkOrder: execution ? {
          id: execution.workOrder.id, woNumber: execution.workOrder.woNumber,
          status: execution.workOrder.status,
        } : null,
      };
    });
    return NextResponse.json({
      success: true, data: { generatedAt: now.toISOString(), items },
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    console.error('[PM forward plan] Could not build read-only planning outlook', error);
    return NextResponse.json({
      success: false, error: 'Could not load PM forward plan',
    }, { status: 500 });
  }
}

