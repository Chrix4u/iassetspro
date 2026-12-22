import { describe, expect, it } from 'vitest';
import { parsePerformanceReportFilters, selectPerformanceReportMachines } from '@/lib/performance-report-filters';

const parse = (query: string) => parsePerformanceReportFilters(new URLSearchParams(query), new Date('2026-12-22T02:00:00Z'));

describe('machine performance report filters', () => {
  it('preserves the current ISO week default and lets historical at values select a period', () => {
    expect(parse('').bounds.label).toBe('2026-W52');
    expect(parse('period=month&at=2024-02-14').bounds.label).toBe('2024-02');
    expect(parse('period=quarter&at=2025-07-31').bounds.label).toBe('Q3 2025');
    expect(parse('period=year&at=2024-06-30').bounds.label).toBe('2024');
  });

  it('validates ISO week/year including long years and cross-year weeks', () => {
    const { bounds } = parse('period=week&year=2020&week=53');
    expect(bounds.label).toBe('2020-W53');
    expect(bounds.since.toISOString()).toBe('2020-12-28T00:00:00.000Z');
    expect(bounds.until.toISOString()).toBe('2021-01-04T00:00:00.000Z');
    expect(() => parse('period=week&year=2025&week=53')).toThrow('Invalid ISO week');
  });

  it('uses inclusive UTC date inputs for custom ranges and rejects invalid/reversed/range overflow', () => {
    const { bounds } = parse('period=custom&since=2024-02-28&until=2024-02-29');
    expect(bounds.since.toISOString()).toBe('2024-02-28T00:00:00.000Z');
    expect(bounds.until.toISOString()).toBe('2024-03-01T00:00:00.000Z');
    for (const q of [
      'period=custom&since=2025-02-29&until=2025-03-04',
      'period=custom&since=2025-02-14&until=2025-02-13',
      'period=custom&since=2024-01-01&until=2026-01-01',
      'period=week&at=oops', 'period=month&at=2025-02-30', 'groupBy=unknown',
    ]) expect(() => parse(q)).toThrow();
  });

  it('matches selected IDs and location together, while leaving the scoped option set untouched', () => {
    const machines = [
      { id: 'm1', plantId: 'p1', departmentId: 'd1', area: 'Area 1' },
      { id: 'm2', plantId: 'p1', departmentId: 'd2', area: 'Area 2' },
      { id: 'm3', plantId: 'p2', departmentId: 'd3', area: 'Area 1' },
    ];
    const query = parse('assetId=m1&assetId=m1&assetId=m2&assetId=unauthorized&plantId=p1&departmentId=d1&area=Area+1&includeFilterOptions=1');
    expect(query.assetIds).toEqual(['m1', 'm2', 'unauthorized']);
    expect(query.includeFilterOptions).toBe(true);
    expect(selectPerformanceReportMachines(machines, query).map(x => x.id)).toEqual(['m1']);
    expect(selectPerformanceReportMachines(machines, parse('assetId=unauthorized'))).toEqual([]);
    expect(machines).toHaveLength(3);
  });
});
