/**
 * Interval-union engineering downtime engine (§5 / §5.1).
 *
 * Machine downtime = union of outage intervals (occurredAt → restoredAt),
 * never WO creation → administrative closure. Overlapping outages of the
 * same machine are unioned so they are never double-counted; a breakdown
 * crossing midnight / a reporting week / a month boundary is split and
 * allocated to the ISO week in which each portion occurred. Open outages
 * (restoredAt null) contribute a provisional portion up to `now`.
 *
 * Durations are minutes (canonical unit, §4.2).
 */

export interface OutageIntervalInput {
  occurredAt: Date;
  restoredAt: Date | null;
  isPlanned: boolean;
  operationalRepair: boolean; // repair while machine remained operational → no outage
  provisional: boolean;
}

export interface WeekAllocation {
  year: number;
  week: number; // ISO week number
  calendarMinutes: number; // union minutes within the week (calendar)
  provisionalMinutes: number; // portion from still-open outages
}

export interface OutageUnionResult {
  totalCalendarMinutes: number;
  provisionalMinutes: number;
  weeks: WeekAllocation[];
  intervals: { start: Date; end: Date; provisional: boolean; planned: boolean }[];
}

/** Merge overlapping [start,end) minute intervals for one machine. */
export function unionIntervals(
  intervals: { start: Date; end: Date; provisional: boolean; planned: boolean }[],
): { start: Date; end: Date; provisional: boolean; planned: boolean }[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: { start: Date; end: Date; provisional: boolean; planned: boolean }[] = [];
  let cur = { ...sorted[0] };
  for (const iv of sorted.slice(1)) {
    if (iv.start.getTime() <= cur.end.getTime()) {
      // overlapping or adjacent — extend; provisional if ANY portion provisional
      if (iv.end.getTime() > cur.end.getTime()) cur.end = iv.end;
      cur.provisional = cur.provisional || iv.provisional;
      cur.planned = cur.planned && iv.planned; // mixed planned/unplanned → unplanned
    } else {
      merged.push(cur);
      cur = { ...iv };
    }
  }
  merged.push(cur);
  return merged;
}

/** ISO-8601 week: [year, week] for a date (weeks start Monday). */
export function isoWeekOf(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // Mon=0..Sun=6
  d.setUTCDate(d.getUTCDate() - dayNum + 3); // nearest Thursday
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  const week =
    1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000));
  return { year: d.getUTCFullYear(), week };
}

/** Monday 00:00 UTC of the ISO week containing `date`. */
export function isoWeekStart(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum);
  return d;
}

const MINUTE_MS = 60 * 1000;

/**
 * Union outage intervals and allocate downtime to ISO weeks.
 * Only qualifying (unplanned, non-operational-repair) outages contribute.
 */
export function computeOutageDowntime(
  outages: OutageIntervalInput[],
  now: Date = new Date(),
): OutageUnionResult {
  const intervals = outages
    .filter((o) => !o.isPlanned && !o.operationalRepair)
    .map((o) => ({
      start: o.occurredAt,
      end: o.restoredAt ?? now, // open outage → provisional portion up to now
      provisional: o.restoredAt == null,
      planned: o.isPlanned,
    }))
    .filter((iv) => iv.end.getTime() > iv.start.getTime());

  const merged = unionIntervals(intervals);

  const byWeek = new Map<string, WeekAllocation>();
  for (const iv of merged) {
    let cursor = new Date(iv.start.getTime());
    const end = iv.end.getTime();
    while (cursor.getTime() < end) {
      const ws = isoWeekStart(cursor);
      const weekEnd = new Date(ws.getTime() + 7 * 24 * 3600 * 1000);
      const segEnd = Math.min(end, weekEnd.getTime());
      const minutes = (segEnd - cursor.getTime()) / MINUTE_MS;
      const { year, week } = isoWeekOf(cursor);
      const key = `${year}-W${week}`;
      const entry = byWeek.get(key) ?? {
        year,
        week,
        calendarMinutes: 0,
        provisionalMinutes: 0,
      };
      entry.calendarMinutes += minutes;
      if (iv.provisional) entry.provisionalMinutes += minutes;
      byWeek.set(key, entry);
      cursor = new Date(weekEnd.getTime());
    }
  }

  const weeks = [...byWeek.values()].sort(
    (a, b) => a.year - b.year || a.week - b.week,
  );

  return {
    totalCalendarMinutes: merged.reduce((s, iv) => s + (iv.end.getTime() - iv.start.getTime()) / MINUTE_MS, 0),
    provisionalMinutes: merged
      .filter((iv) => iv.provisional)
      .reduce((s, iv) => s + (iv.end.getTime() - iv.start.getTime()) / MINUTE_MS, 0),
    weeks,
    intervals: merged,
  };
}
