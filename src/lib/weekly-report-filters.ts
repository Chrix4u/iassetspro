import { isoWeekOf, isoWeeksInYear, weekBounds } from './weekly-record-validation';

export type ReportPeriod = 'week' | 'month' | 'quarter' | 'year' | 'custom';
export type ReportGroup = 'machine' | 'line' | 'department' | 'site';
export interface ReportFilters {
  period: ReportPeriod; groupBy: ReportGroup; year: number; week: number; month: number; quarter: number;
  since: string; until: string; plantId: string; departmentId: string; area: string; assetIds: string[];
}

const asDay = (date: Date) => date.toISOString().slice(0, 10);
function isDay(value: string) {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && asDay(date) === value;
}

export function createReportFilters(now = new Date()): ReportFilters {
  const { year, week } = isoWeekOf(now);
  const month = now.getUTCMonth() + 1;
  const { weekStartDate } = weekBounds(year, week);
  return { period: 'week', groupBy: 'department', year, week, month, quarter: Math.ceil(month / 3),
    since: asDay(weekStartDate), until: asDay(now), plantId: '', departmentId: '', area: '', assetIds: [] };
}

export function reportFilterQuery(filters: ReportFilters): URLSearchParams {
  const params = new URLSearchParams({ period: filters.period, groupBy: filters.groupBy });
  if (filters.period === 'custom') {
    if (!isDay(filters.since) || !isDay(filters.until) || filters.since < "2000-01-01" || filters.until > "2100-12-31" || filters.until < filters.since) {
      throw new Error('Choose a valid start and end date, with the end on or after the start.');
    }
    if (Date.parse(filters.until) - Date.parse(filters.since) >= 366 * 86400000) throw new Error('Choose a range of no more than 366 days.');
    params.set('since', filters.since);
    params.set('until', filters.until);
  } else {
    if (!Number.isInteger(filters.year) || filters.year < 2000 || filters.year > 2100) throw new Error('Choose a year from 2000 to 2100.');
    let date: Date;
    if (filters.period === 'week') {
      if (!Number.isInteger(filters.week) || filters.week < 1 || filters.week > isoWeeksInYear(filters.year)) throw new Error('Choose a valid week for this year.');
      date = weekBounds(filters.year, filters.week).weekStartDate;
    } else {
      const month = filters.period === 'month' ? filters.month : filters.period === 'quarter' ? (filters.quarter - 1) * 3 + 1 : 1;
      if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('Choose a valid reporting period.');
      date = new Date(Date.UTC(filters.year, month - 1, 1));
    }
    params.set('at', asDay(date));
  }
  for (const key of ['plantId', 'departmentId', 'area'] as const) {
    if (filters[key]) params.set(key, filters[key]);
  }
  for (const id of Array.from(new Set(filters.assetIds)).sort()) params.append('assetId', id);
  return params;
}
