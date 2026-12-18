import { describe, it, expect } from 'vitest';
import {
  computeWeeklyReportingMetrics,
  aggregateWeeklyReporting,
} from '../weekly-reporting-metrics';

/**
 * §8 MANDATORY ACCEPTANCE TEST — values from the engineer's handwritten
 * meeting notes (production inputs) plus the stated synthetic test
 * assumptions (engineering values), expected results as specified.
 */
describe('GTP engineer acceptance test — MCA machine (§8)', () => {
  it('primary scenario: AT 1440, ST 480, DT-P 180, DT-E 180, NF 3', () => {
    const m = computeWeeklyReportingMetrics({
      at: 1440,
      st: 480,
      dtP: 180,
      dtE: 180,
      nf: 3,
      engineeringOpen: false,
    });

    // Operational Time: 960 minutes
    expect(m.ot.na).toBe(false);
    expect((m.ot as { value: number }).value).toBe(960);

    // MTBF: 320 minutes (OT/NF = 960/3)
    expect((m.mtbf as { value: number }).value).toBe(320);

    // MTTR: 60 minutes (DT-E/NF = 180/3)
    expect((m.mttr as { value: number }).value).toBe(60);

    // Availability: 84.21% (320/(320+60)×100 = 84.2105…)
    expect((m.availabilityPct as { value: number }).value).toBeCloseTo(84.21, 2);

    // Failure rate: 0.3125 failures per 100 operating minutes (3/960×100)
    expect((m.failureRatePer100OpMinutes as { value: number }).value).toBe(0.3125);

    // Optional hours variant: × 60 conversion
    expect((m.failureRatePer100OpHours as { value: number }).value).toBe(0.3125 * 60);

    // Utilization: 66.67% (960/1440×100)
    expect((m.utilizationPct as { value: number }).value).toBeCloseTo(66.67, 2);

    // Downtime variance: 0 minutes → reconciliation Matched
    expect(m.varianceMinutes).toBe(0);
  });

  it('differing downtime scenario: official MTTR uses ENGINEERING downtime, not production', () => {
    const m = computeWeeklyReportingMetrics({
      at: 1440,
      st: 480,
      dtP: 90, // production recorded 90 min
      dtE: 240, // engineering validated 240 min — authoritative
      nf: 3,
      engineeringOpen: false,
    });
    // MTTR = DT-E/NF = 240/3 = 80 — engineering value, NOT 90/3 = 30
    expect((m.mttr as { value: number }).value).toBe(80);
    // Variance = DT-P − DT-E = 90 − 240 = −150 (both originals preserved)
    expect(m.varianceMinutes).toBe(-150);
    // Availability still from MTBF (unchanged) and engineering MTTR
    expect((m.availabilityPct as { value: number }).value).toBeCloseTo(320 / (320 + 80) * 100, 2);
  });

  it('NF = 0: MTBF and MTTR are N/A (no misleading zero or infinity), never 0/∞', () => {
    const m = computeWeeklyReportingMetrics({ at: 1440, st: 480, dtP: 0, dtE: 0, nf: 0, engineeringOpen: false });
    expect(m.mtbf.na).toBe(true);
    expect(m.mttr.na).toBe(true);
    expect((m.mtbf as { reason: string }).reason).toBe('no_failures');
    // Availability not computable without MTBF/MTTR
    expect(m.availabilityPct.na).toBe(true);
    // Failure rate with 0 failures is a true 0, not N/A
    expect((m.failureRatePer100OpMinutes as { value: number }).value).toBe(0);
    // OT/utilization unaffected
    expect((m.ot as { value: number }).value).toBe(960);
    expect((m.utilizationPct as { value: number }).value).toBeCloseTo(66.67, 2);
  });

  it('missing entries remain distinguishable from zero (null ≠ 0)', () => {
    const m = computeWeeklyReportingMetrics({ at: null, st: null, dtP: null, dtE: 120, nf: 2, engineeringOpen: false });
    expect(m.ot.na).toBe(true); // OT N/A while AT/ST missing
    expect(m.statusFlags.recordIncomplete).toBe(true);
    // Variance null while DT-P not entered — even though DT-E exists
    expect(m.varianceMinutes).toBeNull();
    // A fully-entered record with explicit zeros is NOT incomplete
    const z = computeWeeklyReportingMetrics({ at: 1440, st: 0, dtP: 0, dtE: 0, nf: 0, engineeringOpen: false });
    expect(z.statusFlags.recordIncomplete).toBe(false);
  });

  it('repair downtime already inside ST — never deducted twice from OT', () => {
    // ST 480 INCLUDES the 180 repair downtime; OT = AT − ST = 960 (not 960−180)
    const m = computeWeeklyReportingMetrics({ at: 1440, st: 480, dtP: 180, dtE: 180, nf: 3, engineeringOpen: false });
    expect((m.ot as { value: number }).value).toBe(960);
  });

  it('event-based restoration mean is separately labelled, distinct from weekly MTTR', () => {
    const m = computeWeeklyReportingMetrics(
      { at: 1440, st: 480, dtP: 180, dtE: 180, nf: 3, engineeringOpen: false },
      { totalMinutes: 450, events: 5 }, // completed events: mean 90
    );
    expect((m.eventBasedMeanRestorationMinutes as { value: number }).value).toBe(90);
    expect((m.mttr as { value: number }).value).toBe(60); // unchanged weekly formula
  });

  it('open engineering outage flags the weekly ratio as not a completed-event mean', () => {
    const m = computeWeeklyReportingMetrics({ at: 1440, st: 480, dtP: 180, dtE: 120, nf: 2, engineeringOpen: true });
    expect(m.statusFlags.engineeringOpen).toBe(true);
  });
});

describe('aggregateWeeklyReporting — ratios from underlying totals (§10)', () => {
  it('aggregates machines from totals, never averaging percentages', () => {
    const agg = aggregateWeeklyReporting({
      atTotal: 1440 + 2880, // 4320
      stTotal: 480 + 960, // 1440
      dtPTotal: 180 + 360,
      dtETotal: 180 + 360,
      nfTotal: 3 + 6,
      machineWeeks: 2,
    });
    expect(agg.otTotal).toBe(2880);
    // MTBF from totals: 2880/9 = 320 (a mean of per-machine MTBFs would also be 320 here
    // only by coincidence; totals rule is what the directive mandates)
    expect(agg.mtbf).toBe(320);
    expect(agg.mttr).toBe(60);
    expect(agg.utilizationPct).toBeCloseTo(66.67, 2);
    expect(agg.availabilityPct).toBeCloseTo(84.21, 2);
  });
});
