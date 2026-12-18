/**
 * Production vs Engineering repair-downtime reconciliation (supplemental §7).
 *
 * Engineering validated downtime is authoritative for official maintenance
 * downtime and MTTR reporting; production figures are retained unchanged
 * alongside. Original values are never overwritten in either direction.
 *
 * Statuses (§7): matched / within_tolerance / discrepancy / production_missing /
 * engineering_open / under_investigation / reconciled / approved_exception.
 *
 * Variance = DT-P − DT-E (minutes). Percentage uses the engineering baseline;
 * a zero engineering baseline yields a zero-baseline flag instead of division.
 */

export type ReconciliationStatus =
  | 'matched'
  | 'within_tolerance'
  | 'discrepancy'
  | 'production_missing'
  | 'engineering_open'
  | 'under_investigation'
  | 'reconciled'
  | 'approved_exception'
  | 'pending';

export interface ReconciliationTolerance {
  absoluteMinutes: number;
  percentage: number; // 0–100 of the engineering baseline
}

export const DEFAULT_TOLERANCE: ReconciliationTolerance = {
  absoluteMinutes: 30,
  percentage: 5,
};

export interface ReconciliationInputs {
  productionMinutes: number | null; // DT-P (null = not entered / record missing)
  engineeringMinutes: number | null; // DT-E (null = no validated engineering data)
  engineeringProvisional: boolean; // outage still open (provisional DT-E)
  productionRecordSubmitted: boolean;
  /** set when an authorized correction investigation is in progress */
  underInvestigation?: boolean;
  /** set when an approved exception was granted after investigation */
  approvedException?: boolean;
  /** set after a successful reconciliation sign-off */
  reconciledOverride?: boolean;
}

export interface ReconciliationResult {
  varianceMinutes: number | null;
  absoluteVarianceMinutes: number | null;
  percentageVariance: number | null; // null on zero engineering baseline
  zeroBaselineDiscrepancy: boolean; // DT-E = 0 but DT-P > 0
  status: ReconciliationStatus;
}

export function classifyReconciliation(
  inputs: ReconciliationInputs,
  tolerance: ReconciliationTolerance = DEFAULT_TOLERANCE,
): ReconciliationResult {
  // Resolution-order overrides (manual workflow states)
  if (inputs.approvedException) {
    return {
      varianceMinutes: null,
      absoluteVarianceMinutes: null,
      percentageVariance: null,
      zeroBaselineDiscrepancy: false,
      status: 'approved_exception',
    };
  }
  if (inputs.reconciledOverride) {
    return {
      varianceMinutes: null,
      absoluteVarianceMinutes: null,
      percentageVariance: null,
      zeroBaselineDiscrepancy: false,
      status: 'reconciled',
    };
  }

  // Production record missing — never interpreted as zero downtime
  if (!inputs.productionRecordSubmitted || inputs.productionMinutes == null) {
    return {
      varianceMinutes: null,
      absoluteVarianceMinutes: null,
      percentageVariance: null,
      zeroBaselineDiscrepancy: false,
      status: 'production_missing',
    };
  }

  // Engineering outage still open → DT-E provisional
  if (inputs.engineeringProvisional) {
    const variance =
      inputs.engineeringMinutes == null ? null : inputs.productionMinutes - inputs.engineeringMinutes;
    return {
      varianceMinutes: variance,
      absoluteVarianceMinutes: variance == null ? null : Math.abs(variance),
      percentageVariance: null,
      zeroBaselineDiscrepancy: false,
      status: 'engineering_open',
    };
  }

  // Zero/absent engineering baseline with production downtime recorded
  if (inputs.engineeringMinutes == null || inputs.engineeringMinutes === 0) {
    const discrepancy = inputs.productionMinutes > 0;
    return {
      varianceMinutes: inputs.productionMinutes,
      absoluteVarianceMinutes: inputs.productionMinutes,
      percentageVariance: null, // no division by zero
      zeroBaselineDiscrepancy: discrepancy,
      status: discrepancy ? 'under_investigation' : 'matched', // both zero = matched
    };
  }

  // Standard comparison — variance and tolerance
  const variance = inputs.productionMinutes - inputs.engineeringMinutes;
  const absoluteVariance = Math.abs(variance);
  const percentageVariance = (variance / inputs.engineeringMinutes) * 100;
  const withinAbsolute = absoluteVariance <= tolerance.absoluteMinutes;
  const withinPercentage = Math.abs(percentageVariance) <= tolerance.percentage;

  let status: ReconciliationStatus;
  if (inputs.underInvestigation) status = 'under_investigation';
  else if (variance === 0) status = 'matched';
  else if (withinAbsolute || withinPercentage) status = 'within_tolerance';
  else status = 'discrepancy';

  return {
    varianceMinutes: variance,
    absoluteVarianceMinutes: absoluteVariance,
    percentageVariance,
    zeroBaselineDiscrepancy: false,
    status,
  };
}

/**
 * ST-consistency flag (§6): engineering downtime exceeding production total
 * stoppage is an inconsistency to flag — never a silent modification.
 */
export function engineeringExceedsStoppage(
  st: number | null,
  dtE: number | null,
): boolean {
  return st != null && dtE != null && dtE > st;
}
