import { describe, it, expect } from 'vitest';
import {
  computeOutageDowntime,
  isoWeekOf,
  isoWeekStart,
  unionIntervals,
  type OutageIntervalInput,
} from '../outage-downtime';

const mk = (
  occurredAt: Date,
  restoredAt: Date | null,
  overrides: Partial<OutageIntervalInput> = {},
): OutageIntervalInput => ({
  occurredAt,
  restoredAt,
  isPlanned: false,
  operationalRepair: false,
  provisional: restoredAt == null,
  ...overrides,
});

const d = (s: string) => new Date(s);

describe('isoWeekOf', () => {
  it('classifies ISO weeks (Monday start) correctly', () => {
    expect(isoWeekOf(d('2026-01-01T10:00:00Z'))).toEqual({ year: 2026, week: 1 });
    expect(isoWeekOf(d('2025-12-29T00:00:00Z'))).toEqual({ year: 2026, week: 1 });
    expect(isoWeekOf(d('2026-12-17T00:00:00Z')).week).toBe(51);
  });
  it('week start is a Monday', () => {
    expect(isoWeekStart(d('2026-12-17T13:20:00Z')).getUTCDay()).toBe(1);
  });
});

describe('unionIntervals — overlap handling', () => {
  it('merges overlapping outages of the same machine (no double counting)', () => {
    const merged = unionIntervals([
      { start: d('2026-12-14T08:00Z'), end: d('2026-12-14T12:00Z'), provisional: false, planned: false },
      { start: d('2026-12-14T10:00Z'), end: d('2026-12-14T14:00Z'), provisional: false, planned: false },
    ]);
    expect(merged.length).toBe(1);
    expect(merged[0].start.getTime()).toBe(d('2026-12-14T08:00Z').getTime());
    expect(merged[0].end.getTime()).toBe(d('2026-12-14T14:00Z').getTime());
  });
  it('keeps disjoint intervals separate', () => {
    const merged = unionIntervals([
      { start: d('2026-12-14T08:00Z'), end: d('2026-12-14T09:00Z'), provisional: false, planned: false },
      { start: d('2026-12-14T11:00Z'), end: d('2026-12-14T12:00Z'), provisional: false, planned: false },
    ]);
    expect(merged.length).toBe(2);
  });
});

describe('computeOutageDowntime — §5 scenarios', () => {
  it('excludes planned maintenance and operational repairs from outage downtime', () => {
    const r = computeOutageDowntime(
      [
        mk(d('2026-12-14T08:00Z'), d('2026-12-14T10:00Z')),
        mk(d('2026-12-14T12:00Z'), d('2026-12-14T14:00Z'), { isPlanned: true }),
        mk(d('2026-12-15T08:00Z'), d('2026-12-15T09:00Z'), { operationalRepair: true }),
      ],
      d('2026-12-17T00:00:00Z'),
    );
    expect(r.totalCalendarMinutes).toBe(120);
  });

  it('multiple work orders on one breakdown do not multiply downtime', () => {
    const r = computeOutageDowntime(
      [
        mk(d('2026-12-14T08:00Z'), d('2026-12-14T12:00Z')),
        mk(d('2026-12-14T09:00Z'), d('2026-12-14T12:00Z')),
      ],
      d('2026-12-17T00:00:00Z'),
    );
    expect(r.totalCalendarMinutes).toBe(240);
  });

  it('breakdown crossing midnight', () => {
    const r = computeOutageDowntime([mk(d('2026-12-15T22:00Z'), d('2026-12-16T02:00Z'))], d('2026-12-17T00:00:00Z'));
    expect(r.totalCalendarMinutes).toBe(240);
  });

  it('breakdown crossing an ISO-week boundary allocates each portion to its week', () => {
    const r = computeOutageDowntime([mk(d('2026-12-20T22:00Z'), d('2026-12-21T02:00Z'))], d('2026-12-22T00:00:00Z'));
    expect(r.totalCalendarMinutes).toBe(240);
    expect(r.weeks.length).toBe(2);
    expect(r.weeks.find((w) => w.week === 51)?.calendarMinutes).toBe(120);
    expect(r.weeks.find((w) => w.week === 52)?.calendarMinutes).toBe(120);
  });

  it('open outage is provisional up to now', () => {
    const r = computeOutageDowntime([mk(d('2026-12-16T08:00Z'), null)], d('2026-12-16T10:00Z'));
    expect(r.totalCalendarMinutes).toBe(120);
    expect(r.provisionalMinutes).toBe(120);
    expect(r.weeks[0].provisionalMinutes).toBe(120);
  });

  it('temporary restoration then another failure = two disjoint intervals', () => {
    const r = computeOutageDowntime(
      [
        mk(d('2026-12-16T08:00Z'), d('2026-12-16T10:00Z')),
        mk(d('2026-12-16T11:00Z'), d('2026-12-16T12:00Z')),
      ],
      d('2026-12-17T00:00:00Z'),
    );
    expect(r.totalCalendarMinutes).toBe(180);
    expect(r.intervals.length).toBe(2);
  });
});
