import { productionMachineWhere } from '@/lib/production-machine-scope';
import { weekStartsInPeriod } from '@/lib/period-analytics';
import { loadEngineeringOutages } from '@/services/engineeringOutageSource.service';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { buildPeriodAnalytics } from '@/lib/period-analytics';
import { parsePerformanceReportFilters, selectPerformanceReportMachines } from '@/lib/performance-report-filters';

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

export async function GET(request: NextRequest) {
  const session = getSession(request);
  if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
  if (!hasPermission(session, 'production_records.view')) {
    return json({ success: false, error: 'Forbidden — production_records.view required' }, 403);
  }

  let filters: ReturnType<typeof parsePerformanceReportFilters>;
  try {
    filters = parsePerformanceReportFilters(new URL(request.url).searchParams);
  } catch (error) {
    return json({ success: false, error: error instanceof Error ? error.message : 'Invalid report filters' }, 400);
  }
  const { period, groupBy, bounds } = filters;

  const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess || (filters.plantId &&
      ((plantScope.plantId && plantScope.plantId !== filters.plantId) ||
        (!plantScope.isSystemWide && !plantScope.accessiblePlantIds.includes(filters.plantId))))) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }

  try {
    // Expected register: active machines in scope (NOT existing records).
    const machineWhere: Record<string, unknown> = {
      ...productionMachineWhere,
    };
    if (plantScope?.plantId) machineWhere.plantId = plantScope.plantId;
    else if (!plantScope.isSystemWide) machineWhere.plantId = { in: plantScope.accessiblePlantIds ?? [] };

    const scopedMachines = await db.asset.findMany({
      where: machineWhere,
      select: {
        id: true, plantId: true, departmentId: true, area: true, assetTag: true, name: true,
        plant: { select: { name: true } },
        department: { select: { name: true } },
      },
      orderBy: { assetTag: 'asc' },
    });
    const expectedMachines = selectPerformanceReportMachines(scopedMachines, filters);
    const assetIds = expectedMachines.map((m) => m.id);

    // The saved record and outage metadata can predate an asset's transfer.
    // Apply operator/location scope to those rows as well as the current register.
    const selectedPlant = plantScope.plantId ?? filters.plantId;
    const historicalScope = {
      ...(selectedPlant ? { plantId: selectedPlant } :
        !plantScope.isSystemWide ? { plantId: { in: plantScope.accessiblePlantIds } } : {}),
      ...(filters.departmentId ? { departmentId: filters.departmentId } : {}),
    };

    // Production records overlapping the period (week-start attribution is
    // applied inside buildPeriodAnalytics).
    const records = await db.weeklyMachineOperatingRecord.findMany({
      where: {
        ...historicalScope,
        ...(filters.area ? { productionLineId: filters.area } : {}),
        assetId: { in: assetIds },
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
    const starts = weekStartsInPeriod(bounds);
    const outages = starts.length ? await loadEngineeringOutages(
      assetIds, starts[0], new Date(starts[starts.length - 1].getTime() + 7 * 86400000), undefined, historicalScope,
    ) : [];

    const { fleet, grouped, completion, machineRows } = buildPeriodAnalytics({
      period: bounds,
      expectedMachines: expectedMachines.map((m) => ({
        assetId: m.id,
        plantId: m.plantId,
        departmentId: m.departmentId,
        productionLineId: m.area,
        assetTag: m.assetTag,
      })),
      outages,
      outagesAuthoritative: true,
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

    const groupLabels = new Map<string, string>();
    for (const machine of expectedMachines) {
      if (groupBy === 'machine') groupLabels.set(machine.assetTag, `${machine.assetTag} · ${machine.name}`);
      if (groupBy === 'site' && machine.plant?.name) groupLabels.set(machine.plantId, machine.plant.name);
      if (groupBy === 'department' && machine.departmentId && machine.department?.name) {
        groupLabels.set(machine.departmentId, machine.department.name);
      }
    }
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
        groups: grouped.map(group => ({ ...group, label: groupLabels.get(group.group) ?? group.group })),
        downtimeRanking: ranked,
        ...(filters.includeFilterOptions ? { filterOptions: {
          machines: scopedMachines.map(({ plant, department, ...machine }) => ({
            ...machine, plantName: plant?.name ?? machine.plantId, departmentName: department?.name ?? null,
          })),
        } } : {}),
      },
    });
  } catch {
    // Genuine failure surfaced (P2): never masquerade as empty data.
    return json({ success: false, error: 'Analytics computation failed' }, 500);
  }
}
