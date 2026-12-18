/** Shared human-facing names. Do not change API keys or metric calculations. */
export const WEEKLY_METRIC_LABELS = {
  at: { label: 'Total Available Time (AT)', unit: 'min' },
  st: { label: 'Total Stoppages (ST)', unit: 'min' },
  dtP: { label: 'Production Downtime (DT-P)', unit: 'min' },
  dtE: { label: 'Engineering Downtime (DT-E)', unit: 'min' },
  variance: { label: 'Downtime Variance (DV)', unit: 'min' },
  ot: { label: 'Operational Time (OT)', unit: 'min' },
  nf: { label: 'Number of Failures (NF)', unit: '' },
  mtbf: { label: 'Mean Time Between Failures (MTBF)', unit: 'min' },
  mttr: { label: 'Mean Time To Repair (MTTR)', unit: 'min' },
  mttf: { label: 'Mean Time To Failure (MTTF)', unit: 'min' },
  avail: { label: 'Availability (AV)', unit: '%' },
  failRate: { label: 'Failure Rate (FR)', unit: 'failures per 100 operating minutes' },
  util: { label: 'Utilization (UT)', unit: '%' },
} as const;

export type WeeklyMetricKey = keyof typeof WEEKLY_METRIC_LABELS;

export function weeklyMetricHeading(key: WeeklyMetricKey): string {
  const { label, unit } = WEEKLY_METRIC_LABELS[key];
  return unit ? label + ' — ' + unit : label;
}

const LEGACY_INPUT_HEADERS = {
  at: ['Available Time (min)', 'Available Time (AT)', 'Total Available Time (AT)', 'AT (min)', 'AT'],
  st: ['Total Stopage Time (min)', 'Total Stoppage Time (min)', 'Total Stoppages (ST)', 'ST (min)', 'ST'],
  dtP: ['Repair Downtime (min)', 'Production Downtime (DT-P)', 'Production Repair Downtime (DT-P)', 'DT-P (min)', 'DT-P'],
} as const;

/** Accept both the new exported headings and previously distributed templates.
 * Prefer a present canonical cell, even if explicitly blank or zero. */
export function readWeeklyInputCell(
  row: Record<string, unknown>,
  key: keyof typeof LEGACY_INPUT_HEADERS,
): unknown {
  const names = [weeklyMetricHeading(key), ...LEGACY_INPUT_HEADERS[key]];
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(row, name)) return row[name];
  }
  return undefined;
}
