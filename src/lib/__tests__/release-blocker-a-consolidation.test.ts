import { describe, it, expect } from 'vitest';
import { buildPeriodAnalytics } from '../period-analytics';

/**
 * Release blocker A — mandatory consolidation test.
 *
 * One machine, TWO approved weekly records (each AT 1440, ST 480, DT-P 180,
 * DT-E 180, NF 3) inside the reporting period. Expected consolidated totals:
 * AT 2880 · ST 960 · OT 1920 · DT-P 360 · DT-E 360 · NF 6 · MTBF 320 ·
 * MTTR 60 · Availability 84.21% · Utilization 66.67%.
 *
 * The pre-fix code keyed records by machine ID alone and returned
 * AT 1440 / OT 960 (one record overwrote the other).
 */

const d = (s: string) => new Date(s);

const WEEK1 = { since: d('2026-12-07T00:00Z'), until: d('2026-12-14T00:00Z') };
const WEEK2 = { since: d('2026-12-14T00:00Z'), until: d('2026-12-21T00:00Z') };
const TWO_WEEKS = { since: d('2026-12-07T00:00Z'), until: d('2026-12-21T00:00Z') };

const machine = (assetId: string, tag = 'MCA') => ({
  assetId, plantId: 'plant-a', departmentId: 'dept-x', productionLineId: 'line-1', assetTag: tag,
});

const record = (year: number, week: number, assetId = 'm1') => ({
  assetId, plantId: 'plant-a', departmentId: 'dept-x', productionLineId: 'line-1', assetTag: 'MCA',
  year, week,
  at: 1440, st: 480, dtP: 180,
  status: 'approved',
  engineeringDowntimeMinutes: 180, engineeringFailures: 3, provisional: false,
});

describe('release blocker A — period aggregation across multiple weekly records', () => {
  it('two approved weekly records for one machine consolidate (mandated numbers)', () => {
    const r = buildPeriodAnalytics({
      period: TWO_WEEKS,
      expectedMachines: [machine('m1')],
      outages: [],
      records: [record(2026, 50), record(2026, 51)],
      groupBy: 'machine',
    });

    expect(r.fleet.atTotal).toBe(2880);
    expect(r.fleet.stTotal).toBe(960);
    expect(r.fleet.otTotal).toBe(1920);
    expect(r.fleet.dtPTotal).toBe(360);
    expect(r.fleet.dtETotal).toBe(360);
    expect(r.fleet.nfTotal).toBe(6);
    expect(r.fleet.mtbf).toBe(320);
    expect(r.fleet.mttr).toBe(60);
    expect(r.fleet.availabilityPct).toBeCloseTo(84.21, 2);
    expect(r.fleet.utilizationPct).toBeCloseTo(66.67, 2);
  });

  it('completion counts expected machine-weeks: 1 machine × 2 weeks = 2', () => {
    const r = buildPeriodAnalytics({
      period: TWO_WEEKS,
      expectedMachines: [machine('m1')],
      outages: [],
      records: [record(2026, 50), record(2026, 51)],
      groupBy: 'machine',
    });
    expect(r.completion.expected).toBe(2);
    expect(r.completion.submitted).toBe(2);
    expect(r.completion.approved).toBe(2);
    expect(r.completion.incomplete).toBe(0);
    expect(r.completion.outstanding).toBe(0);
  });

  it('missing machine-weeks are incomplete/outstanding — one record only covers one week', () => {
    const r = buildPeriodAnalytics({
      period: TWO_WEEKS,
      expectedMachines: [machine('m1')],
      outages: [],
      records: [record(2026, 50)], // only one of two expected machine-weeks
      groupBy: 'machine',
    });
    expect(r.completion.expected).toBe(2);
    expect(r.completion.incomplete).toBe(1);
    expect(r.completion.outstanding).toBe(1);
  });

  it('equivalent windows: production and engineering both attributed by week-start', () => {
    // Engineering outage in WEEK1 (Dec 07-14), production record for WEEK2 only.
    // The fleet window covers both; the outage contributes to DT-E, the record
    // contributes to AT/ST — same period bounds for both sides (blocker A).
    const r = buildPeriodAnalytics({
      period: TWO_WEEKS,
      expectedMachines: [machine('m1')],
      outages: [{
        assetId: 'm1',
        occurredAt: d('2026-12-08T08:00Z'),
        restoredAt: d('2026-12-08T12:00Z'),
        isPlanned: false, operationalRepair: false, failureClassified: null,
      }],
      records: [record(2026, 51)], // week 2 record only
      groupBy: 'machine',
    });
    expect(r.fleet.dtETotal).toBe(240); // outage inside the SAME period window
    expect(r.fleet.atTotal).toBe(1440);
  });

  it('single-week window still aggregates exactly one machine-week', () => {
    const r = buildPeriodAnalytics({
      period: WEEK2,
      expectedMachines: [machine('m1')],
      outages: [],
      records: [record(2026, 50), record(2026, 51)], // W50 falls outside
      groupBy: 'machine',
    });
    expect(r.fleet.atTotal).toBe(1440); // only W51 inside the window
    expect(r.fleet.nfTotal).toBe(3);
    expect(r.completion.expected).toBe(1);
  });
});
