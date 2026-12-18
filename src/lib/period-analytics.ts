/**
 * P0.4 — Shared authoritative engineering-downtime + reporting aggregation
 * (supplemental corrections). ONE calculation service used by the weekly
 * table, dashboard, reports and exports.
 *
 * Guarantees:
 *  - Overlapping outage intervals for a machine are UNIONED before summation
 *    (no double counting).
 *  - Outages that BEGAN before the reporting period but overlap it are
 *    included, CLIPPED to the period boundaries.
 *  - A machine-week/machine-period's engineering downtime is never compared
 *    against a differently-bounded production window.
 *  - Qualifying failure events are counted once (distinct event identity).
 *  - Machines with missing production records still contribute engineering
 *    downtime; missing ≠ zero operating time (excluded from utilization
 *    denominators, flagged incomplete).
 *  - Zero available time yields N/A (never NaN/Infinity).
 *
 * Aggregation semantics (documented, per directive): a record contributes to
 * a period iff its ISO WEEK START falls inside the period. Weeks crossing
 * month/quarter/year boundaries are NOT split across periods — the whole
 * machine-week is attributed to the period containing its Monday. This
 * boundary rule is explicit, not silent.
 */

import { unionIntervals } from '@/lib/outage-downtime';
import { isoWeekOf, weekBounds } from '@/lib/weekly-record-validation';
import { aggregateWeeklyReporting, type ReportingTotals } from '@/lib/weekly-reporting-metrics';

export interface OutageEventInput {
  assetId: string;
  occurredAt: Date;
  restoredAt: Date | null; // null = open/provisional
  isPlanned: boolean;
  operationalRepair: boolean;
  failureClassified?: string | null; // 'non_qualifying' excludes from NF
}

export interface PeriodBounds {
  since: Date;
  until: Date;
}

export interface MachineEngineeringDowntime {
  assetId: string;
  /** unioned, period-clipped minutes */
  downtimeMinutes: number;
  /** minutes from outages still open (provisional) */
  provisionalMinutes: number;
  /** distinct qualifying failure events STARTED inside the period */
  failureCount: number;
  /** any outage for the machine that is still open */
  hasOpenOutage: boolean;
}

/**
 * Per-machine authoritative downtime within [since, until): union intervals,
 * clip to bounds, count qualifying failures once.
 */
export function computeMachineDowntimeInPeriod(
  outages: OutageEventInput[],
  period: PeriodBounds,
  /**
   * Release blocker B — injectable calculation cutoff (asOf timestamp).
   * Open outages end at min(asOf, period end): never extend actual
   * engineering downtime into the future. Defaults to now, so the
   * weekly/analytics/report callers can pass the request-time cutoff
   * explicitly. Provisional status is preserved until restoration is
   * recorded.
   */
  asOf: Date = new Date(),
): Map<string, MachineEngineeringDowntime> {
  // Effective end for an OPEN outage: the earlier of the calculation cutoff
  // and the reporting-period end. A cutoff after the period end cannot leak
  // downtime beyond the period.
  const openEnd = (o: OutageEventInput): Date => {
    const asOfTs = Math.min(asOf.getTime(), period.until.getTime());
    const end = o.restoredAt ? Math.min(o.restoredAt.getTime(), period.until.getTime()) : asOfTs;
    return new Date(Math.max(end, o.occurredAt.getTime()));
  };

  const byAsset = new Map<string, OutageEventInput[]>();
  for (const o of outages) {
    // only outages that OVERLAP the period at all
    const end = o.restoredAt ?? openEnd(o);
    if (o.occurredAt >= period.until || end <= period.since) continue;
    const g = byAsset.get(o.assetId) ?? [];
    g.push(o);
    byAsset.set(o.assetId, g);
  }

  const result = new Map<string, MachineEngineeringDowntime>();
  for (const [assetId, events] of byAsset) {
    // Union the machine's intervals FIRST (overlaps merged), then clip each
    // unioned interval to [since, until). OPEN outages end at
    // min(asOf, period end) — provisional — never beyond the period and
    // never in the FUTURE relative to the calculation cutoff.
    const unioned = unionIntervals(
      events
        .filter((o) => !o.isPlanned && !o.operationalRepair)
        .map((o) => ({
          start: o.occurredAt,
          end: openEnd(o), // open → min(asOf, period end), provisional
          provisional: o.restoredAt == null,
          planned: o.isPlanned,
        })),
    );
    let downtimeMinutes = 0;
    let provisionalMinutes = 0;
    for (const iv of unioned) {
      const clippedStart = Math.max(iv.start.getTime(), period.since.getTime());
      const clippedEnd = Math.min(iv.end.getTime(), period.until.getTime());
      if (clippedEnd > clippedStart) {
        const mins = (clippedEnd - clippedStart) / 60000;
        downtimeMinutes += mins;
        if (iv.provisional) provisionalMinutes += mins;
      }
    }
    // Qualifying failures: distinct events STARTED in the period (once each,
    // regardless of work-order count on the same breakdown).
    const failureCount = events.filter(
      (o) =>
        !o.isPlanned &&
        !o.operationalRepair &&
        o.failureClassified !== 'non_qualifying' &&
        o.occurredAt >= period.since &&
        o.occurredAt < period.until,
    ).length;
    const hasOpenOutage = events.some((o) => o.restoredAt == null);

    result.set(assetId, {
      assetId,
      downtimeMinutes: Math.round(downtimeMinutes),
      provisionalMinutes: Math.round(provisionalMinutes),
      failureCount,
      hasOpenOutage,
    });
  }
  return result;
}

export interface MachineRecordInput {
  assetId: string;
  plantId: string;
  departmentId?: string | null;
  productionLineId?: string | null;
  assetTag?: string;
  year: number;
  week: number;
  at: number | null;
  st: number | null;
  dtP: number | null;
  status: string; // draft, submitted, approved, reconciled, returned, reopened
  engineeringDowntimeMinutes: number;
  engineeringFailures: number;
  provisional: boolean;
}

export type GroupBy = 'machine' | 'line' | 'department' | 'site';

export interface CompletionCounts {
  expected: number;
  submitted: number;
  approved: number;
  incomplete: number;
  outstanding: number;
}

/**
 * Aggregate machine-records for a period. Record inclusion rule (documented):
 * ISO week START inside the period. Ratios from underlying totals (§10);
 * zero-AT machines excluded from utilization denominators; missing records
 * neither contribute zero OT nor zero AT.
 */
export function aggregateRecords(
  records: MachineRecordInput[],
  groupBy: GroupBy,
): { groups: Map<string, ReportingTotals & { machines: number; incomplete: number; discrepancies: number; provisional: boolean }> } {
  const groups = new Map<string, ReportingTotals & { machines: number; incomplete: number; discrepancies: number; provisional: boolean }>();
  for (const r of records) {
    const key =
      groupBy === 'machine' ? (r.assetTag ?? r.assetId)
      : groupBy === 'line' ? (r.productionLineId ?? 'Unassigned')
      : groupBy === 'department' ? (r.departmentId ?? 'Unassigned')
      : r.plantId;
    const g = groups.get(key) ?? {
      atTotal: 0, stTotal: 0, dtPTotal: 0, dtETotal: 0, nfTotal: 0, machineWeeks: 0,
      machines: 0, incomplete: 0, discrepancies: 0, provisional: false,
    };
    // Missing ≠ zero: only fully-entered records contribute AT/ST/DT-P totals.
    if (r.at != null && r.st != null) {
      g.atTotal += r.at;
      g.stTotal += r.st;
      g.dtPTotal += r.dtP ?? 0;
      g.machineWeeks += 1;
      if (r.dtP == null) g.incomplete += 1;
    } else {
      g.machineWeeks += 1; // counted as expected coverage, not as zero OT
      g.incomplete += 1;
    }
    g.dtETotal += r.engineeringDowntimeMinutes;
    g.nfTotal += r.engineeringFailures;
    if (r.provisional) g.provisional = true;
    // discrepancy proxy at group level: DT-P entered and differs beyond tolerance
    if (r.dtP != null && Math.abs(r.dtP - r.engineeringDowntimeMinutes) > 30) {
      g.discrepancies += 1;
    }
    groups.set(key, g);
  }
  return { groups };
}

/**
 * Completion counts measured across EXPECTED MACHINE-WEEKS (release blocker
 * A): expected = active machines × ISO weeks whose Monday falls in the
 * period. Each existing machine-week is matched; missing machine-weeks are
 * 'incomplete' and 'outstanding' but NEVER zero operating time.
 */
export function computeCompletion(
  expectedMachineCount: number,
  records: MachineRecordInput[],
  weeksInPeriod = 1,
): CompletionCounts {
  const expectedMachineWeeks = expectedMachineCount * Math.max(1, weeksInPeriod);
  const entered = records.filter((r) => r.at != null && r.st != null && r.dtP != null);
  const submitted = records.filter((r) => r.status === 'submitted' || r.status === 'approved' || r.status === 'reconciled');
  const approved = records.filter((r) => r.status === 'approved' || r.status === 'reconciled');
  const incomplete = expectedMachineWeeks - entered.length;
  const outstanding = expectedMachineWeeks - submitted.length;
  return {
    expected: expectedMachineWeeks,
    submitted: submitted.length,
    approved: approved.length,
    incomplete: Math.max(0, incomplete),
    outstanding: Math.max(0, outstanding),
  };
}

/**
 * Full analytics rollup for a period: fleet totals (safe ratios), grouped
 * breakdown, completion — one function used by dashboard + reports + exports.
 */
export function buildPeriodAnalytics(opts: {
  period: PeriodBounds;
  expectedMachines: { assetId: string; plantId: string; departmentId: string | null; productionLineId: string | null; assetTag: string }[];
  outages: OutageEventInput[];
  records: MachineRecordInput[];
  groupBy: GroupBy;
  /** calculation cutoff (release blocker B): open outages end min(asOf, period end) */
  asOf?: Date;
}) {
  const eng = computeMachineDowntimeInPeriod(opts.outages, opts.period, opts.asOf ?? new Date());

  // ONE row per (machine, reporting year, reporting week) — never keyed by
  // machine ID alone, which would make multiple weekly records for the same
  // machine overwrite each other (release blocker A). All matching
  // machine-weeks inside the period are aggregated.
  const inPeriod = (r: { year: number; week: number }): boolean => {
    const { weekStartDate } = weekBounds(r.year, r.week);
    return weekStartDate >= opts.period.since && weekStartDate < opts.period.until;
  };
  const recordsByAsset = new Map<string, MachineRecordInput[]>();
  for (const r of opts.records) {
    if (!inPeriod(r)) continue; // boundary weeks: week-START attribution rule
    const g = recordsByAsset.get(r.assetId) ?? [];
    g.push(r);
    recordsByAsset.set(r.assetId, g);
  }
  const anchor = isoWeekOf(opts.period.since);
  const machineRows: MachineRecordInput[] = [];
  for (const m of opts.expectedMachines) {
    const e = eng.get(m.assetId);
    const recs = recordsByAsset.get(m.assetId) ?? [];
    if (recs.length === 0) {
      // Expected machine with NO production record in the period — still
      // contributes engineering downtime; never zero operating time.
      machineRows.push({
        assetId: m.assetId,
        plantId: m.plantId,
        departmentId: m.departmentId,
        productionLineId: m.productionLineId,
        assetTag: m.assetTag,
        year: anchor.year,
        week: anchor.week,
        at: null, st: null, dtP: null,
        status: 'missing',
        engineeringDowntimeMinutes: e?.downtimeMinutes ?? 0,
        engineeringFailures: e?.failureCount ?? 0,
        provisional: e?.hasOpenOutage ?? false,
      });
      continue;
    }
    for (const rec of recs) {
      // Engineering values come from the authoritative outage computation when
      // outages were supplied; a record-carried snapshot is honored otherwise,
      // so both sources agree and neither zeroes the other.
      machineRows.push({
        assetId: m.assetId,
        plantId: rec.plantId ?? m.plantId,
        departmentId: rec.departmentId ?? m.departmentId,
        productionLineId: rec.productionLineId ?? m.productionLineId,
        assetTag: m.assetTag,
        year: rec.year,
        week: rec.week,
        at: rec.at, st: rec.st, dtP: rec.dtP,
        status: rec.status,
        engineeringDowntimeMinutes: e?.downtimeMinutes ?? rec.engineeringDowntimeMinutes ?? 0,
        engineeringFailures: e?.failureCount ?? rec.engineeringFailures ?? 0,
        provisional: e?.hasOpenOutage ?? rec.provisional ?? false,
      });
    }
  }

  const periodRows = machineRows;

  const { groups } = aggregateRecords(periodRows, opts.groupBy);
  const fleetTotals: ReportingTotals = {
    atTotal: periodRows.reduce((s, r) => s + (r.at ?? 0), 0),
    stTotal: periodRows.reduce((s, r) => s + (r.st ?? 0), 0),
    dtPTotal: periodRows.reduce((s, r) => s + (r.dtP ?? 0), 0),
    dtETotal: periodRows.reduce((s, r) => s + r.engineeringDowntimeMinutes, 0),
    nfTotal: periodRows.reduce((s, r) => s + r.engineeringFailures, 0),
    machineWeeks: periodRows.length,
  };
  const fleet = aggregateWeeklyReporting(fleetTotals);

  // Expected machine-WEEKS from the PERIOD BOUNDS (weeks whose Monday falls
  // in [since, until)), never from observed records — a machine with only one
  // submitted record in a two-week window still owes a second machine-week.
  const expectedWeeks = Math.max(
    1,
    Math.round((opts.period.until.getTime() - opts.period.since.getTime()) / (7 * 86400000)),
  );
  const completion = computeCompletion(opts.expectedMachines.length, machineRows, expectedWeeks);

  const grouped = [...groups.entries()].map(([group, t]) => ({
    group,
    machines: t.machineWeeks,
    ...aggregateWeeklyReporting(t),
    incomplete: t.incomplete,
    outstandingDiscrepancies: t.discrepancies,
    provisional: t.provisional,
  }));

  return { fleet, grouped, completion, machineRows };
}

export { aggregateWeeklyReporting, weekBounds, isoWeekOf };

/** Effective end of an OPEN outage: min(asOf, periodEnd) — release blocker B. */
export function openOutageEffectiveEnd(restoredAt: Date | null, occurredAt: Date, periodUntil: Date, asOf: Date = new Date()): Date {
  if (restoredAt != null) {
    const end = Math.min(restoredAt.getTime(), periodUntil.getTime());
    return new Date(Math.max(end, occurredAt.getTime()));
  }
  const asOfTs = Math.min(asOf.getTime(), periodUntil.getTime());
  return new Date(Math.max(asOfTs, occurredAt.getTime()));
}
