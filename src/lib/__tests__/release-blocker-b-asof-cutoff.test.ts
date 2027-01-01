import { describe, it, expect } from 'vitest';
import { computeMachineDowntimeInPeriod, buildPeriodAnalytics } from '../period-analytics';

/**
 * Release blocker B — open-outage calculation cutoff (mandatory test).
 *
 * Breakdown: 2026-12-18 07:00 UTC (still open).
 * Calculation cutoff (asOf): 2026-12-18 08:00 UTC.
 * Reporting period ends: 2026-12-21 00:00 UTC.
 * Expected engineering downtime: 60 minutes.
 *
 * The pre-fix code extended the open outage to the period end
 * (Dec 21 00:00) → 3,900 minutes of FUTURE downtime.
 */

const d = (s: string) => new Date(s);
const WEEK = { since: d('2026-12-14T00:00Z'), until: d('2026-12-21T00:00Z') };
const breakdown = { assetId: 'm1', occurredAt: d('2026-12-18T07:00Z'), restoredAt: null, isPlanned: false, operationalRepair: false, failureClassified: null };

describe('release blocker B — injectable asOf cutoff for open outages', () => {
  it('mandatory scenario: open breakdown counts only up to the cutoff → 60 minutes', () => {
    const m = computeMachineDowntimeInPeriod([breakdown], WEEK, d('2026-12-18T08:00Z'));
    expect(m.get('m1')?.downtimeMinutes).toBe(60); // NOT 3,900
    expect(m.get('m1')?.provisionalMinutes).toBe(60);
    expect(m.get('m1')?.hasOpenOutage).toBe(true); // provisional status preserved
  });

  it('cutoff AFTER the period end is clamped to the period end', () => {
    const m = computeMachineDowntimeInPeriod([breakdown], WEEK, d('2026-12-25T00:00Z'));
    // Dec 18 07:00 → Dec 21 00:00 = 2d17h = 3,900 min (clamped at the period end)
    expect(m.get('m1')?.downtimeMinutes).toBe(3900);
  });

  it('cutoff BEFORE the breakdown contributes zero minutes (never negative)', () => {
    const m = computeMachineDowntimeInPeriod([breakdown], WEEK, d('2026-12-17T00:00Z'));
    if (m.has('m1')) {
      // present with zero elapsed minutes — not negative, no future time
      expect(m.get('m1')!.downtimeMinutes).toBe(0);
    }
  });

  it('restored outage is NOT affected by a later asOf (recorded restoration wins)', () => {
    const restored = { ...breakdown, restoredAt: d('2026-12-18T09:30Z') };
    const m = computeMachineDowntimeInPeriod([restored], WEEK, d('2026-12-20T00:00Z'));
    expect(m.get('m1')?.downtimeMinutes).toBe(150); // 07:00→09:30 exactly
  });

  it('restoration beyond the period end is clipped at the period end', () => {
    const restored = { ...breakdown, restoredAt: d('2026-12-22T06:00Z') };
    const m = computeMachineDowntimeInPeriod([restored], WEEK, d('2026-12-18T08:00Z'));
    expect(m.get('m1')?.downtimeMinutes).toBe(3900); // clipped at Dec 21 00:00
    expect(m.get('m1')?.hasOpenOutage).toBe(false); // restoration recorded → not provisional
  });

  it('buildPeriodAnalytics propagates asOf to the fleet DT-E', () => {
    const r = buildPeriodAnalytics({
      period: WEEK,
      expectedMachines: [{ assetId: 'm1', plantId: 'p', departmentId: null, productionLineId: null, assetTag: 'MCA' }],
      outages: [breakdown],
      records: [{
        assetId: 'm1', plantId: 'p', departmentId: null, productionLineId: null, assetTag: 'MCA',
        year: 2026, week: 51, at: 1440, st: 480, dtP: 60, status: 'submitted',
        engineeringDowntimeMinutes: 60, engineeringFailures: 1, provisional: true,
      }],
      groupBy: 'machine',
      asOf: d('2026-12-18T08:00Z'),
    });
    expect(r.fleet.dtETotal).toBe(60);
    expect(r.fleet.dtPTotal).toBe(60);
  });

  it('default asOf = now: an open outage that started in the past counts real elapsed time only', () => {
    const now = Date.now();
    const occurred = new Date(now - 30 * 60000); // 30 minutes ago
    const m = computeMachineDowntimeInPeriod(
      [{ ...breakdown, occurredAt: occurred }],
      { since: new Date(now - 60 * 60000), until: new Date(now + 60 * 60000) },
    );
    expect(m.get('m1')?.downtimeMinutes).toBeGreaterThanOrEqual(30);
    expect(m.get('m1')?.downtimeMinutes).toBeLessThan(60); // ~30 min, not 26 days
  });
});
