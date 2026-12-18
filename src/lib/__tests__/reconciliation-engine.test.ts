import { describe, it, expect } from 'vitest';
import {
  classifyReconciliation,
  DEFAULT_TOLERANCE,
  engineeringExceedsStoppage,
} from '../reconciliation-engine';

describe('classifyReconciliation — supplemental §7 status set', () => {
  it('MCA example: DT-P 180 vs DT-E 180 → matched, variance 0', () => {
    const r = classifyReconciliation({
      productionMinutes: 180,
      engineeringMinutes: 180,
      engineeringProvisional: false,
      productionRecordSubmitted: true,
    });
    expect(r.status).toBe('matched');
    expect(r.varianceMinutes).toBe(0);
    expect(r.percentageVariance).toBe(0);
  });

  it('production record missing → production_missing (never zero)', () => {
    const r = classifyReconciliation({
      productionMinutes: null,
      engineeringMinutes: 180,
      engineeringProvisional: false,
      productionRecordSubmitted: false,
    });
    expect(r.status).toBe('production_missing');
    expect(r.varianceMinutes).toBeNull();
  });

  it('within approved tolerance → within_tolerance', () => {
    const r = classifyReconciliation(
      {
        productionMinutes: 195,
        engineeringMinutes: 180,
        engineeringProvisional: false,
        productionRecordSubmitted: true,
      },
      { absoluteMinutes: 30, percentage: 5 },
    );
    expect(r.status).toBe('within_tolerance');
    expect(r.percentageVariance).toBeCloseTo(8.3333, 3);
  });

  it('beyond tolerance → discrepancy (both directions)', () => {
    expect(
      classifyReconciliation({ productionMinutes: 400, engineeringMinutes: 180, engineeringProvisional: false, productionRecordSubmitted: true }, DEFAULT_TOLERANCE).status,
    ).toBe('discrepancy');
    expect(
      classifyReconciliation({ productionMinutes: 180, engineeringMinutes: 400, engineeringProvisional: false, productionRecordSubmitted: true }, DEFAULT_TOLERANCE).status,
    ).toBe('discrepancy');
  });

  it('engineering outage still open → engineering_open (provisional)', () => {
    const r = classifyReconciliation({
      productionMinutes: 180,
      engineeringMinutes: 120,
      engineeringProvisional: true,
      productionRecordSubmitted: true,
    });
    expect(r.status).toBe('engineering_open');
    expect(r.varianceMinutes).toBe(60);
    expect(r.percentageVariance).toBeNull();
  });

  it('zero engineering baseline with production downtime → zero-baseline flag, under investigation, no divide-by-zero', () => {
    const r = classifyReconciliation({
      productionMinutes: 90,
      engineeringMinutes: 0,
      engineeringProvisional: false,
      productionRecordSubmitted: true,
    });
    expect(r.status).toBe('under_investigation');
    expect(r.zeroBaselineDiscrepancy).toBe(true);
    expect(r.percentageVariance).toBeNull();
  });

  it('both zero → matched', () => {
    const r = classifyReconciliation({
      productionMinutes: 0,
      engineeringMinutes: 0,
      engineeringProvisional: false,
      productionRecordSubmitted: true,
    });
    expect(r.status).toBe('matched');
  });

  it('manual workflow states: under_investigation / reconciled / approved_exception overrides', () => {
    expect(
      classifyReconciliation({ productionMinutes: 400, engineeringMinutes: 180, engineeringProvisional: false, productionRecordSubmitted: true, underInvestigation: true }).status,
    ).toBe('under_investigation');
    expect(
      classifyReconciliation({ productionMinutes: 400, engineeringMinutes: 180, engineeringProvisional: false, productionRecordSubmitted: true, reconciledOverride: true }).status,
    ).toBe('reconciled');
    expect(
      classifyReconciliation({ productionMinutes: 400, engineeringMinutes: 180, engineeringProvisional: false, productionRecordSubmitted: true, approvedException: true }).status,
    ).toBe('approved_exception');
  });
});

describe('engineeringExceedsStoppage — §6 consistency flag', () => {
  it('flags DT-E > ST for investigation instead of silent modification', () => {
    expect(engineeringExceedsStoppage(480, 500)).toBe(true);
    expect(engineeringExceedsStoppage(480, 480)).toBe(false);
    expect(engineeringExceedsStoppage(null, 500)).toBe(false);
  });
});
