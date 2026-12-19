/**
 * §6 validation for the simplified weekly production record (AT / ST / DT-P).
 * Shared by API and UI so both enforce identical rules. NULL = not entered,
 * distinct from an explicit zero.
 */

export interface WeeklyRecordDraft {
  at: number | null; // Available Time (minutes)
  st: number | null; // Total Stoppage Time (minutes, includes repair downtime)
  dt: number | null; // Production Repair Downtime (minutes)
}

export interface ValidationFailure {
  field: string;
  message: string;
}

/** Minutes in an ISO week (168h) — the reporting-period duration cap. */
export const WEEK_MINUTES = 7 * 24 * 60;

export function validateWeeklyRecord(draft: WeeklyRecordDraft): ValidationFailure[] {
  const errors: ValidationFailure[] = [];
  const { at, st, dt } = draft;

  for (const [field, value] of Object.entries({ at, st, dt })) {
    if (value != null && (typeof value !== "number" || !Number.isFinite(value))) {
      errors.push({ field, message: "Enter a valid number of minutes" });
    }
  }

  // Non-negativity on entered values
  if (at != null && at < 0) errors.push({ field: 'at', message: 'Available Time must be non-negative' });
  if (st != null && st < 0) errors.push({ field: 'st', message: 'Total Stoppage Time must be non-negative' });
  if (dt != null && dt < 0) errors.push({ field: 'dt', message: 'Repair Downtime must be non-negative' });

  // AT within the reporting-period duration
  if (at != null && at > WEEK_MINUTES) {
    errors.push({ field: 'at', message: 'Available Time cannot exceed the reporting period (168h)' });
  }

  // ST ≤ AT; DT ≤ ST (repair downtime is a subset of total stoppage)
  if (at != null && st != null && st > at) {
    errors.push({ field: 'st', message: 'Total Stoppage Time cannot exceed Available Time' });
  }
  if (st != null && dt != null && dt > st) {
    errors.push({ field: 'dt', message: 'Repair Downtime cannot exceed Total Stoppage Time' });
  }

  return errors;
}

/** Submission requires the three primary fields (explicit zeros allowed). */
export function isSubmittable(draft: WeeklyRecordDraft): boolean {
  return draft.at != null && draft.st != null && draft.dt != null && validateWeeklyRecord(draft).length === 0;
}

/** Only an editable row with complete, valid values may be submitted. */
export function canSubmitWeeklyRow(row: { locked: boolean; recordStatus: string }, draft: WeeklyRecordDraft): boolean {
  return !row.locked && ['missing', 'draft', 'returned', 'reopened'].includes(row.recordStatus) && isSubmittable(draft);
}

/** ISO-8601 week helpers (Monday start). */
export function isoWeekOf(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);
  return { year: d.getUTCFullYear(), week: 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000)) };
}

export function isoWeekStart(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum);
  return d;
}

/** Monday→Sunday bounds for an ISO year/week (reporting calendar). */
export function weekBounds(year: number, week: number): { weekStartDate: Date; weekEndDate: Date } {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week1Start = isoWeekStart(jan4);
  const weekStart = new Date(week1Start.getTime() + (week - 1) * 7 * 24 * 3600 * 1000);
  const weekEnd = new Date(weekStart.getTime() + 6 * 24 * 3600 * 1000);
  return { weekStartDate: weekStart, weekEndDate: weekEnd };
}

/** ISO week count for a year (52 or 53) — long-year rule (P0.2). */
export function isoWeeksInYear(year: number): number {
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const dec31 = new Date(Date.UTC(year, 11, 31));
  const weekdayJan1 = (jan1.getUTCDay() + 6) % 7; // 0=Mon
  const weekdayDec31 = (dec31.getUTCDay() + 6) % 7;
  return weekdayJan1 === 3 || weekdayDec31 === 3 ? 53 : 52;
}
