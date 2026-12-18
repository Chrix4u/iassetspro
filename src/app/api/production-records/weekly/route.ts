import { productionMachineWhere } from '@/lib/production-machine-scope';
import type { Prisma } from '@prisma/client';
import { loadEngineeringOutages } from '@/services/engineeringOutageSource.service';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope, applyPlantScope } from '@/lib/plant-scope';
import { writeWeeklyRecord, validatePeriod } from '@/services/weeklyRecordWrite.service';
import { classifyReconciliation, DEFAULT_TOLERANCE } from '@/lib/reconciliation-engine';
import { computeWeeklyReportingMetrics } from '@/lib/weekly-reporting-metrics';
import { computeMachineDowntimeInPeriod } from '@/lib/period-analytics';
import { weekBounds, isoWeekOf } from '@/lib/weekly-record-validation';

/**
 * Weekly production reporting API — corrected (P0 corrections directive).
 *
 * GET:  17-column rows for a validated ISO (year, week); plant scope applied;
 *       server-side pagination (offset/limit) with total + filtered counts.
 *       Engineering DT-E/NF derived with the SAME authoritative downtime
 *       computation used by analytics (unioned intervals, clipped to the
 *       week, cross-week outages allocated correctly).
 * POST: single-record save/submit → shared weeklyRecordWrite service
 *       (validation, permissions, plant scope, approved-record lock,
 *       concurrency-safe transaction).
 * PUT:  BULK save — array of records in ONE request (autosave/bulk entry),
 *       each routed through the same service; per-row results returned.
 */

const VIEW_PERM = 'production_records.view';

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
    if (!hasPermission(session, VIEW_PERM)) {
      return json({ success: false, error: 'Forbidden — production_records.view required' }, 403);
    }

    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get('year'));
    const week = Number(searchParams.get('week'));
    if (!validatePeriod(year, week)) {
      return json({ success: false, error: 'Invalid reporting period (ISO year/week out of range)' }, 400);
    }
    const { weekStartDate, weekEndDate } = weekBounds(year, week);
    const nextWeekStart = new Date(weekStartDate.getTime() + 7 * 86400000);

    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }
    const departmentId = searchParams.get('departmentId') ?? undefined;
    const productionLineId = searchParams.get('productionLineId') ?? undefined;
    const search = searchParams.get('search')?.toLowerCase() ?? '';
    const statusFilter = searchParams.get('status') ?? undefined;
    const discrepancyOnly = searchParams.get('discrepancyOnly') === 'true';
    const offset = Math.max(0, Number(searchParams.get('offset') ?? 0));
    const limit = Math.min(Math.max(1, Number(searchParams.get('limit') ?? 200)), 500);

    // Machine register (scoped) — page window for large registers (§4/P1.7).
    const where: Prisma.AssetWhereInput = {
      ...productionMachineWhere,
      ...(departmentId ? { departmentId } : {}),
      ...(productionLineId ? { area: productionLineId } : {}),
      ...(search ? { OR: [
        { assetTag: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ] } : {}),
    };
    if (plantScope?.plantId) where.plantId = plantScope.plantId;
    else if (!plantScope.isSystemWide) where.plantId = { in: plantScope.accessiblePlantIds ?? [] };
    void applyPlantScope;

    const { area: _areaFilter, ...areaWhere } = where;
    const filteredView = Boolean(statusFilter || discrepancyOnly);
    const recordScope: Prisma.WeeklyMachineOperatingRecordWhereInput = { year, week, asset: where };
    const [total, assets, areas, submittedCount, approvedCount, completeCount] = await Promise.all([
      db.asset.count({ where }),
      db.asset.findMany({
        where,
        select: {
          id: true, name: true, assetTag: true, plantId: true, departmentId: true, area: true,
          plant: { select: { code: true, name: true } },
          department: { select: { id: true, name: true } },
        },
        orderBy: { assetTag: 'asc' },
        ...(filteredView ? {} : { skip: offset, take: limit }),
      }),
      db.asset.findMany({ where: { ...areaWhere, area: { not: null } }, distinct: ['area'], select: { area: true }, orderBy: { area: 'asc' } }),
      db.weeklyMachineOperatingRecord.count({ where: { ...recordScope, status: { in: ['submitted', 'approved', 'reconciled'] } } }),
      db.weeklyMachineOperatingRecord.count({ where: { ...recordScope, status: { in: ['approved','reconciled'] } } }),
      db.weeklyMachineOperatingRecord.count({ where: { ...recordScope,
        availableMinutes: { not: null }, totalStoppageMinutes: { not: null }, productionRepairDowntimeMinutes: { not: null },
      } }),
    ]);

    const assetIds = assets.map((a) => a.id);
    const records = assetIds.length
      ? await db.weeklyMachineOperatingRecord.findMany({ where: { year, week, assetId: { in: assetIds } } })
      : [];
    const byAsset = new Map(records.map((r) => [r.assetId, r]));

    // Engineering outages overlapping the week — unioned + clipped (authoritative).
    const outages = await loadEngineeringOutages(assetIds, weekStartDate, nextWeekStart);
    const outagesByAsset = new Map<string, typeof outages>();
    for (const o of outages) {
      const g = outagesByAsset.get(o.assetId) ?? [];
      g.push(o);
      outagesByAsset.set(o.assetId, g);
    }

    const rows = assets.map((asset) => {
      const record = byAsset.get(asset.id) ?? null;
      const engOutages = outagesByAsset.get(asset.id) ?? [];

      // DT-E: union intervals, clip to THIS week (cross-week outages split
      // correctly across their ISO weeks). Release blocker B: an OPEN outage
      // ends at min(now, week end) — never counted into the future.
      const eng = computeMachineDowntimeInPeriod(engOutages, { since: weekStartDate, until: nextWeekStart }).get(asset.id);
      const dtE = eng?.downtimeMinutes ?? 0;
      const nf = eng?.failureCount ?? 0;
      const engineeringOpen = eng?.hasOpenOutage ?? false;
      const restored = engOutages.filter(o => o.restoredAt && !o.isPlanned && !o.operationalRepair &&
        o.failureClassified !== 'non_qualifying' && o.occurredAt >= weekStartDate && o.occurredAt < nextWeekStart);
      const eventRestorationTotal = restored.reduce((sum, o) => sum + (o.restoredAt!.getTime() - o.occurredAt.getTime()) / 60000, 0);

      const at = record?.availableMinutes ?? null;
      const st = record?.totalStoppageMinutes ?? null;
      const dtP = record?.productionRepairDowntimeMinutes ?? null;

      const metrics = computeWeeklyReportingMetrics(
        { at, st, dtP, dtE, nf, engineeringOpen },
        restored.length > 0 ? { totalMinutes: Math.round(eventRestorationTotal), events: restored.length } : null,
      );

      const recon = classifyReconciliation(
        {
          productionMinutes: dtP,
          engineeringMinutes: dtE,
          engineeringProvisional: engineeringOpen,
          productionRecordSubmitted: record != null && record.status !== 'draft',
          underInvestigation: record?.reconciliationStatus === 'under_investigation',
          reconciledOverride: record?.reconciliationStatus === 'reconciled',
          approvedException: record?.reconciliationStatus === 'approved_exception',
        },
        DEFAULT_TOLERANCE,
      );


      return {
        assetId: asset.id,
        code: asset.assetTag,
        name: asset.name,
        plant: asset.plant.code,
        department: asset.department?.name ?? null,
        productionLineId: asset.area,
        inputs: { at, st, dt: dtP },
        remarks: record?.remarks ?? null,
        recordId: record?.id ?? null,
        recordStatus: record?.status ?? 'missing',
        locked: record != null && ['approved', 'reconciled'].includes(record.status),
        engineering: {
          downtimeMinutes: dtE,
          failures: nf,
          provisional: engineeringOpen,
          events: engOutages.map((o) => ({
            id: o.id,
            title: o.title,
            occurredAt: o.occurredAt,
            restoredAt: o.restoredAt,
            status: o.status,
            workOrders: o.workOrders,
          })),
        },
        metrics,
        reconciliation: recon,
      };
    });

    let filtered = rows;
    if (statusFilter) filtered = filtered.filter((r) => r.recordStatus === statusFilter);
    if (discrepancyOnly) {
      filtered = filtered.filter((r) =>
        ['discrepancy', 'production_missing', 'engineering_open', 'under_investigation'].includes(r.reconciliation.status),
      );
    }

    // Completion counts the complete scoped register, not the visible page.
    const completion = {
      expected: total,
      submitted: submittedCount,
      approved: approvedCount,
      incomplete: Math.max(0, total - completeCount),
      outstanding: Math.max(0, total - submittedCount),
    };

    return json({
      success: true,
      data: {
        year, week,
        weekStartDate: weekStartDate.toISOString().slice(0, 10),
        weekEndDate: weekEndDate.toISOString().slice(0, 10),
        currentIsoWeek: isoWeekOf(new Date()),
        timezone: 'Africa/Accra',
        tolerance: DEFAULT_TOLERANCE,
        rows: filteredView ? filtered.slice(offset, offset + limit) : filtered,
        areaOptions: areas.flatMap(a => a.area ? [{ id: a.area, name: a.area }] : []),
        completion,
        page: { offset, limit, total, filtered: filteredView ? filtered.length : total },
      },
    });
  } catch {
    return json({ success: false, error: 'Failed to load weekly records' }, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
    if (!hasPermission(session, 'production_records.update')) {
      return json({ success: false, error: 'Forbidden — production_records.update required' }, 403);
    }

    const body = await request.json();
    const { assetId, year, week, action, record } = body as {
      assetId: string;
      year: number;
      week: number;
      action: 'save' | 'submit';
      record: { at: number | null; st: number | null; dt: number | null; remarks?: string | null; evidence?: string | null };
    };

    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }
    const result = await writeWeeklyRecord(
      { session, accessiblePlantIds: plantScope.isSystemWide ? null : plantScope.plantId ? [plantScope.plantId] : plantScope.accessiblePlantIds },
      { assetId, year, week, action },
      { at: record.at, st: record.st, dt: record.dt, remarks: record.remarks ?? undefined, evidence: record.evidence ?? undefined },
    );

    if (!result.ok) {
      const f = result.failure;
      const status =
        f.code === 'not_found' ? 404 :
        f.code === 'out_of_scope' || f.code === 'forbidden' ? 403 :
        f.code === 'forbidden_status' ? 409 :
        f.code === 'bad_period' ? 400 : 400;
      return json({ success: false, error: f.code, failures: 'failures' in f ? f.failures : undefined }, status);
    }
    return json({ success: true, data: { recordId: result.recordId, status: result.status } });
  } catch {
    return json({ success: false, error: 'Failed to save weekly record' }, 500);
  }
}

/**
 * BULK save (P0.3): one controlled request for many machines — replaces
 * hundreds of parallel single saves. Each row is routed through the shared
 * write service; per-row results preserve original row indices.
 */
export async function PUT(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
    if (!hasPermission(session, 'production_records.update')) {
      return json({ success: false, error: 'Forbidden — production_records.update required' }, 403);
    }

    const body = await request.json();
    const { year, week, records } = body as {
      year: number;
      week: number;
      records: { assetId: string; at: number | null; st: number | null; dt: number | null; remarks?: string | null }[];
    };
    if (!Array.isArray(records) || records.length === 0 || records.length > 500) {
      return json({ success: false, error: 'records must be a non-empty array of at most 500 rows' }, 400);
    }
    if (!validatePeriod(year, week)) {
      return json({ success: false, error: 'Invalid reporting period' }, 400);
    }

    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }
    const ctx = {
      session,
      accessiblePlantIds: plantScope.isSystemWide ? null : plantScope.plantId ? [plantScope.plantId] : plantScope.accessiblePlantIds,
    };

    const results: { assetId: string; ok: boolean; error?: string; failures?: unknown }[] = [];
    let saved = 0;
    for (const rec of records) {
      const r = await writeWeeklyRecord(ctx, { assetId: rec.assetId, year, week, action: 'save' }, {
        at: rec.at, st: rec.st, dt: rec.dt, remarks: rec.remarks ?? undefined,
      });
      if (r.ok) saved += 1;
      results.push({
        assetId: rec.assetId,
        ok: r.ok,
        error: r.ok ? undefined : r.failure.code,
        failures: !r.ok && 'failures' in r.failure ? r.failure.failures : undefined,
      });
    }
    return json({ success: true, data: { saved, total: records.length, results } });
  } catch {
    return json({ success: false, error: 'Bulk save failed' }, 500);
  }
}
