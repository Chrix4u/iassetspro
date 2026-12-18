import { describe, it, expect } from 'vitest';
import {
  computeMachineDowntimeInPeriod,
  computeCompletion,
  buildPeriodAnalytics,
} from '../period-analytics';

const d = (s: string) => new Date(s);
const O = (over: Partial<Parameters<typeof computeMachineDowntimeInPeriod>[0][number]> = {}) => ({
  assetId: 'm1',
  occurredAt: d('2026-12-16T08:00Z'),
  restoredAt: d('2026-12-16T12:00Z'),
  isPlanned: false,
  operationalRepair: false,
  failureClassified: null,
  ...over,
});

const WEEK = { since: d('2026-12-14T00:00Z'), until: d('2026-12-21T00:00Z') };
const MONTH = { since: d('2026-12-01T00:00Z'), until: d('2027-01-01T00:00Z') };

describe('computeMachineDowntimeInPeriod — union + clipping (P0.4)', () => {
  it('overlapping outages are unioned, not double counted', () => {
    const m = computeMachineDowntimeInPeriod([
      O({ occurredAt: d('2026-12-16T08:00Z'), restoredAt: d('2026-12-16T12:00Z') }),
      O({ occurredAt: d('2026-12-16T10:00Z'), restoredAt: d('2026-12-16T14:00Z') }),
    ], WEEK);
    expect(m.get('m1')?.downtimeMinutes).toBe(360); // 08→14 union, not 480
  });

  it('outage begun BEFORE the period is included, clipped at the boundary', () => {
    const m = computeMachineDowntimeInPeriod([
      O({ occurredAt: d('2026-12-12T20:00Z'), restoredAt: d('2026-12-16T04:00Z') }),
    ], WEEK);
    expect(m.get('m1')?.downtimeMinutes).toBe(2 * 24 * 60 + 4 * 60); // Mon 00:00 → Thu 04:00 = 3120
  });

  it('outage crossing the period END is clipped at until', () => {
    const m = computeMachineDowntimeInPeriod([
      O({ occurredAt: d('2026-12-19T22:00Z'), restoredAt: d('2026-12-24T02:00Z') }),
    ], WEEK);
    expect(m.get('m1')?.downtimeMinutes).toBe(26 * 60); // Fri 22:00 → Sun 24:00 = 1560
  });

  it('week window vs month window produce different downtime for the same outages (no cross-boundary bleed)', () => {
    const outages = [
      O({ occurredAt: d('2026-12-02T08:00Z'), restoredAt: d('2026-12-02T12:00Z') }), // week 49
      O({ occurredAt: d('2026-12-16T08:00Z'), restoredAt: d('2026-12-16T12:00Z') }), // week 51
    ];
    const week = computeMachineDowntimeInPeriod(outages, WEEK);
    const month = computeMachineDowntimeInPeriod(outages, MONTH);
    expect(week.get('m1')?.downtimeMinutes).toBe(240); // only W51 outage
    expect(month.get('m1')?.downtimeMinutes).toBe(480); // both in December
  });

  it('qualifying failures counted once per event; non-qualifying, planned and operational excluded from NF', () => {
    const m = computeMachineDowntimeInPeriod([
      O(),
      O({ failureClassified: 'non_qualifying' }),
      O({ isPlanned: true }),
      O({ operationalRepair: true }),
    ], WEEK);
    expect(m.get('m1')?.failureCount).toBe(1);
  });

  it('open outage is provisional and clipped to min(asOf, period end)', () => {
    // Release blocker B: explicit future cutoff clamps at the period end.
    const m = computeMachineDowntimeInPeriod([
      O({ occurredAt: d('2026-12-19T20:00Z'), restoredAt: null }),
    ], WEEK, d('2027-01-01T00:00Z'));
    expect(m.get('m1')?.downtimeMinutes).toBe(28 * 60); // Fri 20:00 → Sun 24:00 = 1680
    expect(m.get('m1')?.provisionalMinutes).toBe(28 * 60);
    expect(m.get('m1')?.hasOpenOutage).toBe(true);
  });

  it('outage entirely outside the period is excluded', () => {
    const m = computeMachineDowntimeInPeriod([
      O({ occurredAt: d('2026-11-02T08:00Z'), restoredAt: d('2026-11-02T12:00Z') }),
    ], WEEK);
    expect(m.has('m1')).toBe(false);
  });

  it('machines with no production record still carry engineering downtime (missing ≠ dropped)', () => {
    const m = computeMachineDowntimeInPeriod([O()], WEEK);
    expect(m.get('m1')?.downtimeMinutes).toBe(240);
    // (production side absence is handled in buildPeriodAnalytics)
  });
});

describe('computeCompletion — from the expected register (P0.4)', () => {
  const mk = (over: Partial<Parameters<typeof computeCompletion>[1][number]> = {}) => ({
    assetId: 'm1', plantId: 'p', departmentId: null, productionLineId: null, assetTag: 'M',
    year: 2026, week: 51, at: 1440, st: 480, dtP: 180,
    status: 'submitted', engineeringDowntimeMinutes: 180, engineeringFailures: 3, provisional: false,
    ...over,
  });

  it('missing machine-weeks counted incomplete/outstanding but never zero OT', () => {
    const c = computeCompletion(10, [mk()]);
    expect(c.expected).toBe(10);
    expect(c.incomplete).toBe(9);
    expect(c.outstanding).toBe(9);
    expect(c.submitted).toBe(1);
  });

  it('draft with entered values is not incomplete but is outstanding', () => {
    const c = computeCompletion(1, [mk({ status: 'draft' })]);
    expect(c.incomplete).toBe(0);
    expect(c.outstanding).toBe(1);
  });

  it('approved and reconciled count as submitted+approved', () => {
    const c = computeCompletion(2, [mk({ status: 'approved' }), mk({ assetId: 'm2', status: 'reconciled' })]);
    expect(c.approved).toBe(2);
    expect(c.submitted).toBe(2);
    expect(c.outstanding).toBe(0);
  });
});

describe('buildPeriodAnalytics — fleet + groups + zero-safety (P0.4)', () => {
  const machines = [
    { assetId: 'm1', plantId: 'plant-a', departmentId: 'dept-x', productionLineId: 'line-1', assetTag: 'MCA' },
    { assetId: 'm2', plantId: 'plant-a', departmentId: 'dept-y', productionLineId: null, assetTag: 'MCB' },
  ];

  it('zero available time yields N/A ratios, never NaN/Infinity', () => {
    const records = [
      { assetId: 'm1', plantId: 'plant-a', departmentId: 'dept-x', productionLineId: 'line-1', assetTag: 'MCA',
        year: 2026, week: 51, at: 0, st: 0, dtP: 0, status: 'submitted',
        engineeringDowntimeMinutes: 0, engineeringFailures: 0, provisional: false },
      { assetId: 'm2', plantId: 'plant-a', departmentId: 'dept-y', productionLineId: null, assetTag: 'MCB',
        year: 2026, week: 51, at: null, st: null, dtP: null, status: 'missing',
        engineeringDowntimeMinutes: 120, engineeringFailures: 1, provisional: false },
    ];
    const r = buildPeriodAnalytics({
      period: WEEK, expectedMachines: machines, outages: [], records, groupBy: 'site',
    });
    // m1: AT 0 → utilization N/A (0/0 guarded), not NaN:
    expect(Number.isFinite(r.fleet.utilizationPct ?? Number.NaN)).toBe(false); // N/A = null
    expect(r.fleet.utilizationPct).toBeNull();
    expect(r.fleet.otTotal).toBe(0);
    // m2 missing → contributes engineering downtime but no zero-OT:
    expect(r.fleet.dtETotal).toBe(120);
    expect(r.fleet.nfTotal).toBe(1);
    expect(r.completion.incomplete).toBe(1);
  });

  it('grouped aggregation from totals; boundary weeks attributed by week-start (documented rule)', () => {
    // Documented rule: a machine-week belongs to the period containing its
    // MONDAY. W48 (Mon 2026-11-23) and W49 (Mon 2026-11-30) are NOVEMBER
    // weeks even though their Sundays extend toward December; W51 (Mon
    // 2026-12-14) is a DECEMBER week. Nothing is silently split across
    // month boundaries — attribution is whole-week and explicit.
    const records = [
      { assetId: 'm1', plantId: 'plant-a', departmentId: 'dept-x', productionLineId: 'line-1', assetTag: 'MCA',
        year: 2026, week: 48, at: 1440, st: 480, dtP: 180, status: 'approved',
        engineeringDowntimeMinutes: 180, engineeringFailures: 3, provisional: false }, // November week
      { assetId: 'm2', plantId: 'plant-a', departmentId: 'dept-y', productionLineId: null, assetTag: 'MCB',
        year: 2026, week: 51, at: 1440, st: 480, dtP: 180, status: 'approved',
        engineeringDowntimeMinutes: 180, engineeringFailures: 3, provisional: false }, // December week
    ];
    const r = buildPeriodAnalytics({
      period: MONTH, expectedMachines: machines, outages: [], records, groupBy: 'site',
    });
    // Only the December-week record contributes production totals:
    expect(r.fleet.atTotal).toBe(1440);
    expect(r.fleet.stTotal).toBe(480);
    expect(r.fleet.otTotal).toBe(960);
    // Expected measured in MACHINE-WEEKS (release blocker A): December 2026
    // contains 4 ISO week-starts (W49–W52) × 2 machines = 8 expected
    // machine-weeks; only 1 submitted (m2's W51 record; the November week of
    // m1 does not bleed into December):
    expect(r.completion.expected).toBe(8);
    expect(r.completion.submitted).toBe(1);
    expect(r.completion.outstanding).toBe(7);
  });

  it('engineer MCA example aggregates exactly', () => {
    const records = [
      { assetId: 'm1', plantId: 'plant-a', departmentId: 'dept-x', productionLineId: 'line-1', assetTag: 'MCA',
        year: 2026, week: 51, at: 1440, st: 480, dtP: 180, status: 'submitted',
        engineeringDowntimeMinutes: 180, engineeringFailures: 3, provisional: false },
    ];
    const r = buildPeriodAnalytics({
      period: WEEK, expectedMachines: [machines[0]], outages: [], records, groupBy: 'machine',
    });
    expect(r.fleet.otTotal).toBe(960);
    expect(r.fleet.mtbf).toBe(320);
    expect(r.fleet.mttr).toBe(60);
    expect(r.fleet.availabilityPct).toBeCloseTo(84.21, 2);
    expect(r.fleet.failureRatePer100OpMinutes).toBeCloseTo(0.3125, 4);
    expect(r.fleet.utilizationPct).toBeCloseTo(66.67, 2);
    expect(r.grouped[0].group).toBe('MCA');
    expect(r.grouped[0].machines).toBe(1);
  });
});
