import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, isAdmin, hasPermission } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { validatePeriod } from '@/services/weeklyRecordWrite.service';
import {
  buildPeriodAnalytics,
  weekBounds,
  type GroupBy,
} from '@/lib/period-analytics';
import { isoWeekOf } from '@/lib/weekly-record-validation';

/**
 * Analytics + consolidated reporting API — corrected (P0.4).
 *
 * ONE authoritative computation (period-analytics) shared with the weekly
 * table, dashboard, reports and exports: unioned outage intervals clipped to
 * the period, qualifying failures counted once, engineering downtime included
 * for machines with missing production records, completion measured against
 * the EXPECTED register, zero-AT safety, and the documented week-start
 * attribution rule for periods spanning month/quarter/year boundaries.
 *
 * Failure transparency (P2): genuine computation errors surface as
 * success:false — the client renders an explicit error state, never a
 * silent "no data" empty card.
 */

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function periodBounds(kind: string, ref: Date): { since: Date; until: Date; label: string } {
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  switch (kind) {
    case 'week': {
      const { year, week } = isoWeekOf(ref);
      const { weekStartDate } = weekBounds(year, week);
      return {
        since: weekStartDate,
        until: new Date(weekStartDate.getTime() + 7 * 86400000),
        label: `${year}-W${String(week).padStart(2, '0')}`,
      };
    }
    case 'month': {
      const start = new Date(Date.UTC(y, m, 1));
      return { since: start, until: new Date(Date.UTC(y, m + 1, 1)), label: `${y}-${String(m + 1).padStart(2, '0')}` };
    }
    case 'quarter': {
      const q = Math.floor(m / 3);
      const start = new Date(Date.UTC(y, q * 3, 1));
      return { since: start, until: new Date(Date.UTC(y, q * 3 + 3, 1)), label: `Q${q + 1} ${y}` };
    }
    case 'year': {
      const start = new Date(Date.UTC(y, 0, 1));
      return { since: start, until: new Date(Date.UTC(y + 1, 0, 1)), label: `${y}` };
    }
    default:
      throw new Error(`Unsupported period kind: ${kind}`);
  }
}

export async function GET(request: NextRequest) {
  const session = getSession(request);
  if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
  if (!hasPermission(session, 'production_records.view')) {
    return json({ success: false, error: 'Forbidden — production_records.view required' }, 403);
  }

  const { searchParams } = new URL(request.url);
  const period = (searchParams.get('period') ?? 'week') as string;
  const groupBy = (searchParams.get('groupBy') ?? 'site') as GroupBy;
  const at = searchParams.get('at') ? new Date(searchParams.get('at')!) : new Date();

  let bounds: { since: Date; until: Date; label: string };
  try {
    bounds = periodBounds(period, at);
  } catch {
    return json({ success: false, error: `Unsupported period kind '${period}' (week|month|quarter|year)` }, 400);
  }

  const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }

  try {
    // Expected register: active machines in scope (NOT existing records).
    const machineWhere: Record<string, unknown> = {
      isActive: true,
      status: { notIn: ['decommissioned', 'disposed'] },
    };
    if (plantScope?.plantId) machineWhere.plantId = plantScope.plantId;
    else if (!plantScope.isSystemWide) machineWhere.plantId = { in: plantScope.accessiblePlantIds ?? [] };

    const expectedMachines = await db.asset.findMany({
      where: machineWhere,
      select: { id: true, plantId: true, departmentId: true, productionLineId: true, assetTag: true },
    });
    const assetIds = expectedMachines.map((m) => m.id);

    // Production records overlapping the period (week-start attribution is
    // applied inside buildPeriodAnalytics).
    const records = await db.weeklyMachineOperatingRecord.findMany({
      where: {
        ...(plantScope?.plantId ? { plantId: plantScope.plantId } : {}),
        assetId: { in: assetIds },
        ...(!plantScope.isSystemWide && !plantScope.plantId
          ? { plantId: { in: plantScope.accessiblePlantIds ?? [] } } : {}),
        weekStartDate: { lt: bounds.until },
        weekEndDate: { gte: bounds.since },
      },
      select: {
        assetId: true, plantId: true, departmentId: true, productionLineId: true,
        year: true, week: true,
        availableMinutes: true, totalStoppageMinutes: true, productionRepairDowntimeMinutes: true,
        status: true,
        engineeringDowntimeMinutes: true, engineeringFailureCount: true,
      },
    });

    // Engineering outages overlapping the period for the SAME machines
    // (unioned + clipped inside the analytics service).
    const outages = assetIds.length
      ? await db.machineOutageEvent.findMany({
          where: {
            assetId: { in: assetIds },
            occurredAt: { lt: bounds.until },
            OR: [{ restoredAt: null }, { restoredAt: { gte: bounds.since } }],
          },
          select: {
            assetId: true, occurredAt: true, restoredAt: true,
            isPlanned: true, operationalRepair: true, failureClassified: true,
          },
        })
      : [];

    const { fleet, grouped, completion, machineRows } = buildPeriodAnalytics({
      period: bounds,
      expectedMachines: expectedMachines.map((m) => ({
        assetId: m.id,
        plantId: m.plantId,
        departmentId: m.departmentId,
        productionLineId: m.productionLineId,
        assetTag: m.assetTag,
      })),
      outages,
      records: records.map((r) => ({
        assetId: r.assetId,
        plantId: r.plantId,
        departmentId: r.departmentId,
        productionLineId: r.productionLineId,
        year: r.year,
        week: r.week,
        at: r.availableMinutes,
        st: r.totalStoppageMinutes,
        dtP: r.productionRepairDowntimeMinutes,
        status: r.status,
        engineeringDowntimeMinutes: r.engineeringDowntimeMinutes ?? 0,
        engineeringFailures: r.engineeringFailureCount ?? 0,
        provisional: false,
      })),
      groupBy,
    });

    // Machine downtime ranking (P2 dashboard): top engineering downtime machines.
    const ranked = [...machineRows]
      .sort((a, b) => b.engineeringDowntimeMinutes - a.engineeringDowntimeMinutes)
      .slice(0, 10)
      .map((r) => ({
        assetTag: r.assetTag ?? r.assetId,
        assetId: r.assetId,
        dtE: r.engineeringDowntimeMinutes,
        nf: r.engineeringFailures,
        provisional: r.provisional,
      }));

    return json({
      success: true,
      data: {
        period: { kind: period, label: bounds.label, since: bounds.since.toISOString(), until: bounds.until.toISOString() },
        units: 'minutes (canonical); failure rate per 100 operating minutes',
        attributionRule: 'a machine-week contributes to a period iff its ISO week START falls inside the period; boundary weeks are attributed whole to the period containing their Monday',
        fleet,
        completion,
        unresolvedDiscrepancies: grouped.reduce((s, g) => s + g.outstandingDiscrepancies, 0),
        hasProvisionalEngineeringData: grouped.some((g) => g.provisional),
        groups: grouped,
        downtimeRanking: ranked,
      },
    });
  } catch {
    // Genuine failure surfaced (P2): never masquerade as empty data.
    return json({ success: false, error: 'Analytics computation failed' }, 500);
  }
}
