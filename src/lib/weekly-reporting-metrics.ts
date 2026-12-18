/**
 * GTP Engineer's confirmed weekly production reporting formulas (supplemental
 * directive §5). All durations in MINUTES (canonical reporting unit).
 *
 *   OT  = AT − ST            (repair downtime already inside ST — never deducted twice)
 *   NF  = distinct qualifying engineering failure events in the week
 *   MTBF = OT / NF           (minutes; N/A + failure-free OT when NF = 0)
 *   MTTR = DT-E / NF         (engineer's weekly formula; engineering DT is authoritative)
 *   Availability(%) = MTBF / (MTBF + MTTR) × 100
 *   Failure Rate    = NF / OT × 100   (failures per 100 OPERATING MINUTES — not a %)
 *   Utilization(%)  = OT / AT × 100
 *   Variance        = DT-P − DT-E     (both originals preserved independently)
 *
 * Missing values stay distinguishable from zero (§6). Zero denominators are
 * handled safely; NF = 0 never yields misleading 0/∞ MTBF or MTTR.
 */

export type NaReason =
  | 'no_failures'
  | 'missing_at'
  | 'missing_st'
  | 'missing_dt'
  | 'missing_ot'
  | 'incomplete_record';

export type Opt<T> = { value: T; na: false } | { na: true; reason: NaReason };

const NA = (reason: NaReason): Opt<number> => ({ na: true, reason });
const V = (value: number): Opt<number> => ({ value, na: false });

export interface WeeklyReportingInputs {
  // Production-entered (nullable = not yet entered — distinct from zero)
  at: number | null; // Available Time (minutes)
  st: number | null; // Total Stoppage Time (minutes, includes repair downtime)
  dtP: number | null; // Production Repair Downtime (minutes)
  // Engineering (authoritative); 0 when no outage recorded, null if not computed
  dtE: number | null; // Engineering Repair Downtime (minutes)
  nf: number; // Number of qualifying engineering failure events in week
  engineeringOpen: boolean; // any outage for this machine-week still open
}

export interface WeeklyReportingMetrics {
  ot: Opt<number>; // Operational Time = AT − ST
  mtbf: Opt<number>; // minutes
  mttr: Opt<number>; // minutes — engineer's weekly formula DT-E / NF
  availabilityPct: Opt<number>; // MTBF / (MTBF + MTTR) × 100
  failureRatePer100OpMinutes: Opt<number>; // NF / OT × 100 (label: failures per 100 operating minutes)
  failureRatePer100OpHours: Opt<number>; // optional unit-converted variant
  utilizationPct: Opt<number>; // OT / AT × 100
  varianceMinutes: number | null; // DT-P − DT-E (null when DT-P not entered)
  /** Event-based restoration mean where completed-event data exists — separately labelled (§5). */
  eventBasedMeanRestorationMinutes: Opt<number>;
  statusFlags: {
    recordIncomplete: boolean; // AT/ST/DT-P not fully entered
    engineeringOpen: boolean; // weekly ratio not a completed-event mean
  };
}

export function computeWeeklyReportingMetrics(
  inputs: WeeklyReportingInputs,
  completedEventRestoration: { totalMinutes: number; events: number } | null = null,
): WeeklyReportingMetrics {
  const incomplete = inputs.at == null || inputs.st == null;

  // OT = AT − ST (repair downtime already included in ST)
  const ot: Opt<number> =
    inputs.at == null || inputs.st == null
      ? NA('incomplete_record')
      : V(inputs.at - inputs.st);

  // MTBF = OT / NF (minutes)
  let mtbf: Opt<number>;
  if (inputs.nf === 0) mtbf = NA('no_failures');
  else if (ot.na) mtbf = NA(ot.na ? ot.reason : 'missing_ot');
  else mtbf = V(ot.value / inputs.nf);

  // MTTR = DT-E / NF — engineer's weekly reporting formula
  let mttr: Opt<number>;
  if (inputs.nf === 0) mttr = NA('no_failures');
  else if (inputs.dtE == null) mttr = NA('missing_dt');
  else mttr = V(inputs.dtE / inputs.nf);

  // Availability = MTBF / (MTBF + MTTR) × 100 — only when both present
  let availabilityPct: Opt<number>;
  if (mtbf.na) availabilityPct = NA(mtbf.reason);
  else if (mttr.na) availabilityPct = NA(mttr.reason);
  else {
    const denom = mtbf.value + mttr.value;
    availabilityPct = denom === 0 ? NA('no_failures') : V((mtbf.value / denom) * 100);
  }

  // Failure Rate = NF / OT × 100 → failures per 100 OPERATING MINUTES
  let failureRatePer100OpMinutes: Opt<number>;
  if (ot.na || ot.value === 0) failureRatePer100OpMinutes = NA(ot.na ? ot.reason : 'missing_ot');
  else failureRatePer100OpMinutes = V((inputs.nf / ot.value) * 100);
  const failureRatePer100OpHours: Opt<number> = failureRatePer100OpMinutes.na
    ? NA(failureRatePer100OpMinutes.reason)
    : V(failureRatePer100OpMinutes.value * 60);

  // Utilization = OT / AT × 100 — AT = 0 yields N/A (0/0 guarded, never NaN)
  const utilizationPct: Opt<number> =
    inputs.at == null ? NA('missing_at')
    : ot.na ? NA(ot.reason)
    : inputs.at === 0 ? NA('missing_at')
    : V((ot.value / inputs.at) * 100);

  // Variance = DT-P − DT-E (only once production DT entered)
  const varianceMinutes =
    inputs.dtP == null ? null : inputs.dtE == null ? null : inputs.dtP - inputs.dtE;

  // Event-based restoration mean — separately labelled, never mixed into the weekly MTTR
  const eventBasedMeanRestorationMinutes: Opt<number> =
    completedEventRestoration && completedEventRestoration.events > 0
      ? V(completedEventRestoration.totalMinutes / completedEventRestoration.events)
      : NA('no_failures');

  return {
    ot,
    mtbf,
    mttr,
    availabilityPct,
    failureRatePer100OpMinutes,
    failureRatePer100OpHours,
    utilizationPct,
    varianceMinutes,
    eventBasedMeanRestorationMinutes,
    statusFlags: { recordIncomplete: incomplete, engineeringOpen: inputs.engineeringOpen },
  };
}

/**
 * Aggregate ratios from underlying TOTALS (§10) — never averages of
 * machine percentages or weekly ratios.
 */
export interface ReportingTotals {
  atTotal: number; // sum of available time
  stTotal: number;
  dtPTotal: number;
  dtETotal: number;
  nfTotal: number;
  machineWeeks: number;
}

export function aggregateWeeklyReporting(t: ReportingTotals) {
  const otTotal = t.atTotal - t.stTotal;
  const mtbf = t.nfTotal > 0 ? otTotal / t.nfTotal : null;
  const mttr = t.nfTotal > 0 ? t.dtETotal / t.nfTotal : null;
  return {
    atTotal: t.atTotal,
    stTotal: t.stTotal,
    otTotal,
    dtPTotal: t.dtPTotal,
    dtETotal: t.dtETotal,
    nfTotal: t.nfTotal,
    utilizationPct: t.atTotal > 0 ? (otTotal / t.atTotal) * 100 : null,
    mtbf,
    mttr,
    availabilityPct: mtbf != null && mttr != null && mtbf + mttr > 0 ? (mtbf / (mtbf + mttr)) * 100 : null,
    failureRatePer100OpMinutes: otTotal > 0 ? (t.nfTotal / otTotal) * 100 : null,
  };
}
