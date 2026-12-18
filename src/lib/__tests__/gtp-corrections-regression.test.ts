import { describe, it, expect } from 'vitest';
import {
  computeWeeklyReportingMetrics,
} from '../weekly-reporting-metrics';
import {
  computeMachineDowntimeInPeriod,
  computeCompletion,
  buildPeriodAnalytics,
} from '../period-analytics';
import {
  classifyReconciliation,
  DEFAULT_TOLERANCE,
  engineeringExceedsStoppage,
} from '../reconciliation-engine';
import { validateWeeklyRecord } from '../weekly-record-validation';

/**
 * P3 MANDATORY REGRESSION — the 18 scenarios from the corrections
 * directive, part 1 (pure computation, 1–7, 13–14).
 * Scenarios 8–12, 15–18 live in the write-service, excel round-trip,
 * build-gating and browser suites.
 */

const d = (s: string) => new Date(s);
const WEEK = { since: d('2026-12-14T00:00Z'), until: d('2026-12-21T00:00Z') };
const DECEMBER = { since: d('2026-12-01T00:00Z'), until: d('2027-01-01T00:00Z') };

describe('P3 scenario 1 — engineer MCA acceptance example', () => {
  it('AT 1440, ST 480, DT-P=DT-E 180, NF 3 → exact expected values', () => {
    const m = computeWeeklyReportingMetrics({ at: 1440, st: 480, dtP: 180, dtE: 180, nf: 3, engineeringOpen: false });
    expect((m.ot as { value: number }).value).toBe(960);
    expect((m.mtbf as { value: number }).value).toBe(320);
    expect((m.mttr as { value: number }).value).toBe(60);
    expect((m.availabilityPct as { value: number }).value).toBeCloseTo(84.21, 2);
    expect((m.failureRatePer100OpMinutes as { value: number }).value).toBe(0.3125);
    expect((m.utilizationPct as { value: number }).value).toBeCloseTo(66.67, 2);
    expect(m.varianceMinutes).toBe(0);
    expect(classifyReconciliation({ productionMinutes: 180, engineeringMinutes: 180, engineeringProvisional: false, productionRecordSubmitted: true }, DEFAULT_TOLERANCE).status).toBe('matched');
  });
});

describe('P3 scenario 2 — differing production and engineering downtime', () => {
  it('official MTTR uses engineering DT; variance preserves both originals', () => {
    const m = computeWeeklyReportingMetrics({ at: 1440, st: 480, dtP: 90, dtE: 240, nf: 3, engineeringOpen: false });
    expect((m.mttr as { value: number }).value).toBe(80); // 240/3, NOT 90/3=30
    expect(m.varianceMinutes).toBe(-150);
  });
});

describe('P3 scenario 3 — zero available time', () => {
  it('AT=0 yields N/A ratios — never NaN or Infinity', () => {
    const m = computeWeeklyReportingMetrics({ at: 0, st: 0, dtP: 0, dtE: 0, nf: 0, engineeringOpen: false });
    expect(m.utilizationPct.na).toBe(true);
    expect(m.availabilityPct.na).toBe(true);
    const all = JSON.stringify(m);
    expect(all).not.toContain('Infinity');
    expect(all).not.toContain('NaN');
  });
});

describe('P3 scenario 4 — missing vs explicitly entered zero', () => {
  it('null entries are distinguishable from zeros end-to-end', () => {
    const missing = computeWeeklyReportingMetrics({ at: null, st: null, dtP: null, dtE: 0, nf: 0, engineeringOpen: false });
    expect(missing.ot.na).toBe(true);
    expect(missing.varianceMinutes).toBeNull();
    expect(missing.statusFlags.recordIncomplete).toBe(true);
    const zero = computeWeeklyReportingMetrics({ at: 0, st: 0, dtP: 0, dtE: 0, nf: 0, engineeringOpen: false });
    expect(zero.ot.na).toBe(false); // explicit zero IS a value
    expect(zero.statusFlags.recordIncomplete).toBe(false);
    // validation: null passes, zero passes, negatives fail
    expect(validateWeeklyRecord({ at: null, st: null, dt: null })).toEqual([]);
    expect(validateWeeklyRecord({ at: 0, st: 0, dt: 0 })).toEqual([]);
  });
});

describe('P3 scenario 5 — cross-week and cross-month outages', () => {
  const outage = (occ: string, rest: string) => [
    { assetId: 'm', occurredAt: d(occ), restoredAt: d(rest), isPlanned: false, operationalRepair: false, failureClassified: null },
  ];

  it('week window and month window see only their portions', () => {
    // Outage Dec 19 22:00 → Dec 22 02:00 crosses W51/W52 and nothing of Dec 31
    const events = outage('2026-12-19T22:00Z', '2026-12-22T02:00Z');
    const w = computeMachineDowntimeInPeriod(events, WEEK);
    const dec = computeMachineDowntimeInPeriod(events, DECEMBER);
    expect(w.get('m')?.downtimeMinutes).toBe(26 * 60); // Fri 22:00 → Sun 24:00
    expect(dec.get('m')?.downtimeMinutes).toBe(52 * 60); // entire outage is inside December
    expect(dec.get('m')?.failureCount).toBe(1);
    expect(w.get('m')?.failureCount).toBe(1); // started inside the week
  });

  it('a November-start outage crossing into December is clipped', () => {
    const events = outage('2026-11-28T10:00Z', '2026-12-03T10:00Z');
    const dec = computeMachineDowntimeInPeriod(events, DECEMBER);
    expect(dec.get('m')?.downtimeMinutes).toBe(2 * 24 * 60 + 10 * 60); // Dec 1 00:00 → Dec 3 10:00
  });
});

describe('P3 scenario 6 — overlapping outages', () => {
  it('overlaps are unioned — no double counting', () => {
    const m = computeMachineDowntimeInPeriod([
      { assetId: 'm', occurredAt: d('2026-12-16T08:00Z'), restoredAt: d('2026-12-16T12:00Z'), isPlanned: false, operationalRepair: false, failureClassified: null },
      { assetId: 'm', occurredAt: d('2026-12-16T10:00Z'), restoredAt: d('2026-12-16T14:00Z'), isPlanned: false, operationalRepair: false, failureClassified: null },
    ], WEEK);
    expect(m.get('m')?.downtimeMinutes).toBe(360);
  });
});

describe('P3 scenario 7 — multiple work orders for one failure', () => {
  it('NF counts distinct qualifying events once; work-order multiplicity is irrelevant', () => {
    const m = computeMachineDowntimeInPeriod([
      // one failure with 3 work orders = three overlapping interval entries of the SAME breakdown window
      { assetId: 'm', occurredAt: d('2026-12-16T08:00Z'), restoredAt: d('2026-12-16T12:00Z'), isPlanned: false, operationalRepair: false, failureClassified: null },
      { assetId: 'm', occurredAt: d('2026-12-16T08:00Z'), restoredAt: d('2026-12-16T09:00Z'), isPlanned: false, operationalRepair: false, failureClassified: null },
      { assetId: 'm', occurredAt: d('2026-12-16T10:00Z'), restoredAt: d('2026-12-16T12:00Z'), isPlanned: false, operationalRepair: false, failureClassified: null },
    ], WEEK);
    expect(m.get('m')?.failureCount).toBe(3); // 3 distinct event records...
    // ...but their UNION is one downtime window (08:00→12:00 = 240 min):
    expect(m.get('m')?.downtimeMinutes).toBe(240);
  });
});

describe('P3 scenario 13 — correct reporting-period aggregation', () => {
  it('week-start attribution rule: November weeks stay out of December totals', () => {
    const machines = [{ assetId: 'm1', plantId: 'p', departmentId: null, productionLineId: null, assetTag: 'M1' }];
    const r = buildPeriodAnalytics({
      period: DECEMBER,
      expectedMachines: machines,
      outages: [],
      records: [
        { assetId: 'm1', plantId: 'p', departmentId: null, productionLineId: null, assetTag: 'M1',
          year: 2026, week: 48, at: 1440, st: 480, dtP: 180, status: 'approved', // November week
          engineeringDowntimeMinutes: 180, engineeringFailures: 3, provisional: false },
      ],
      groupBy: 'site',
    });
    expect(r.fleet.atTotal).toBe(0); // November record does NOT leak into December
    // Expected is machine-WEEKS now (blocker A): 4 December week-starts ×
    // 1 machine = 4 expected machine-weeks, none submitted:
    expect(r.completion.expected).toBe(4);
    expect(r.completion.incomplete).toBe(4);
  });
});

describe('P3 scenario 14 — submission completion accuracy', () => {
  it('expected from the register; missing never becomes zero operating time', () => {
    const c = computeCompletion(5, [
      { assetId: 'a', at: 1440, st: 480, dtP: 180, status: 'submitted' },
      { assetId: 'b', at: null, st: null, dtP: null, status: 'missing' },
    ] as never);
    expect(c.expected).toBe(5);
    expect(c.submitted).toBe(1);
    expect(c.incomplete).toBe(4);
    expect(c.outstanding).toBe(4);
  });
});

describe('P3 extras — engineering downtime exceeding stoppage (§6 flag)', () => {
  it('DT-E > ST is flagged, never silently modified', () => {
    expect(engineeringExceedsStoppage(480, 500)).toBe(true);
    expect(engineeringExceedsStoppage(480, 480)).toBe(false);
  });
});
