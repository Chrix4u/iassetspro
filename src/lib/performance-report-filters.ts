import { isoWeekOf, isoWeeksInYear, weekBounds } from './weekly-record-validation';

const DAY_MS = 86_400_000;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const MAX_CUSTOM_DAYS = 366;
const periods = ['week', 'month', 'quarter', 'year', 'custom'] as const;
const groups = ['machine', 'line', 'department', 'site'] as const;

export type ReportPeriod = typeof periods[number];
export type ReportGrouping = typeof groups[number];
type ReportBounds = { since: Date; until: Date; label: string };

function dateOnly(value: string | null): Date {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Expected a date in YYYY-MM-DD format');
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value ||
      date.getUTCFullYear() < MIN_YEAR || date.getUTCFullYear() > MAX_YEAR) {
    throw new Error('Invalid reporting date; choose a year from 2000 to 2100');
  }
  return date;
}

function single(params: URLSearchParams, key: string): string | null {
  const values = params.getAll(key);
  if (values.length > 1) throw new Error('Supply only one ' + key + ' value');
  return values[0] ?? null;
}

function optionalDimension(params: URLSearchParams, key: string, limit: number) {
  const raw = single(params, key);
  if (raw !== null && (raw.length > limit || /[\x00-\x1f\x7f]/.test(raw))) throw new Error('Invalid ' + key + ' filter');
  return raw || undefined;
}

function weekRange(year: number, week: number): ReportBounds {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR ||
      !Number.isInteger(week) || week < 1 || week > isoWeeksInYear(year)) throw new Error('Invalid ISO week');
  const { weekStartDate } = weekBounds(year, week);
  return { since: weekStartDate, until: new Date(weekStartDate.getTime() + 7 * DAY_MS), label: year + '-W' + String(week).padStart(2, '0') };
}

function conventionalRange(kind: Exclude<ReportPeriod, 'custom'>, ref: Date): ReportBounds {
  const y = ref.getUTCFullYear(), m = ref.getUTCMonth();
  if (kind === 'week') {
    const { year, week } = isoWeekOf(ref);
    return weekRange(year, week);
  }
  const q = Math.floor(m / 3);
  const [begin, size, label] = kind === 'month' ? [m, 1, y + '-' + String(m + 1).padStart(2, '0')]
    : kind === 'quarter' ? [q * 3, 3, 'Q' + (q + 1) + ' ' + y] : [0, 12, String(y)];
  return { since: new Date(Date.UTC(y, begin, 1)), until: new Date(Date.UTC(y, begin + size, 1)), label };
}

export function parsePerformanceReportFilters(params: URLSearchParams, now = new Date()) {
  const period = (single(params, 'period') ?? 'week') as ReportPeriod;
  const groupBy = (single(params, 'groupBy') ?? 'site') as ReportGrouping;
  if (!periods.includes(period)) throw new Error('Unsupported reporting period (week, month, quarter, year, or custom)');
  if (!groups.includes(groupBy)) throw new Error('Unsupported grouping (machine, line, department, or site)');

  const at = single(params, 'at'), week = single(params, 'week'), year = single(params, 'year');
  const from = single(params, 'since'), through = single(params, 'until');
  let bounds: ReportBounds;
  if (period === 'custom') {
    if (at !== null || week !== null || year !== null) throw new Error('A custom range uses since and until only');
    const since = dateOnly(from), end = dateOnly(through);
    const until = new Date(end.getTime() + DAY_MS);
    if (until <= since || until.getTime() - since.getTime() > MAX_CUSTOM_DAYS * DAY_MS) {
      throw new Error('Custom reporting range must be in order and contain no more than 366 days');
    }
    bounds = { since, until, label: from + ' to ' + through };
  } else if (week !== null || year !== null) {
    if (period !== 'week' || from !== null || through !== null || at !== null ||
        !week || !year || !/^\d{1,2}$/.test(week) || !/^\d{4}$/.test(year)) throw new Error('Invalid ISO week');
    bounds = weekRange(Number(year), Number(week));
  } else {
    if (from !== null || through !== null) throw new Error('since and until require a custom report period');
    // Preserve historical requests using ISO timestamp references, while rejecting
    // impossible calendar dates that Date would otherwise normalize silently.
    let ref = now;
    if (at !== null) {
      dateOnly(at.slice(0, 10));
      if (at.length !== 10 && !/^\d{4}-\d{2}-\d{2}T/.test(at)) throw new Error('Invalid report reference date');
      ref = new Date(at);
      if (!Number.isFinite(ref.getTime())) throw new Error('Invalid report reference date');
    }
    bounds = conventionalRange(period, ref);
  }

  const ids = params.getAll('assetId');
  if (ids.length > 250 || ids.some(id => !/^[A-Za-z0-9_-]{1,128}$/.test(id))) throw new Error('Invalid machine selection (choose no more than 250 machines)');
  return {
    period, groupBy, bounds, assetIds: [...new Set(ids)],
    plantId: optionalDimension(params, 'plantId', 128),
    departmentId: optionalDimension(params, 'departmentId', 128),
    area: optionalDimension(params, 'area', 200),
    includeFilterOptions: single(params, 'includeFilterOptions') === '1',
  };
}

type Dimensions = Pick<ReturnType<typeof parsePerformanceReportFilters>, 'assetIds' | 'plantId' | 'departmentId' | 'area'>;

/** Filter authorized machines only; never use user dimensions to broaden ownership scope. */
export function selectPerformanceReportMachines<T extends { id: string; plantId: string; departmentId: string | null; area: string | null }>(
  authorized: readonly T[], filters: Dimensions,
): T[] {
  const selected = new Set(filters.assetIds);
  return authorized.filter(machine =>
    (!selected.size || selected.has(machine.id)) &&
    (!filters.plantId || machine.plantId === filters.plantId) &&
    (!filters.departmentId || machine.departmentId === filters.departmentId) &&
    (!filters.area || machine.area === filters.area));
}
