import { describe, expect, it } from 'vitest';
import { createReportFilters, reportFilterQuery } from './weekly-report-filters';

describe('machine performance report filter contract', () => {
  const base = createReportFilters(new Date('2024-12-30T09:00:00Z'));

  it('selects the correct ISO week across a calendar year boundary', () => {
    expect(base).toMatchObject({ period: 'week', year: 2025, week: 1 });
    expect(reportFilterQuery(base).get('at')).toBe('2024-12-30');
  });

  it('sends historical periods and all scoped machine filters together', () => {
    const params = reportFilterQuery({ ...base, period: 'quarter', year: 2024, quarter: 3,
      plantId: 'p1', departmentId: 'd1', area: 'Area & line', assetIds: ['a2', 'a1'] });
    expect(params.get('at')).toBe('2024-07-01');
    expect(params.getAll('assetId')).toEqual(['a1', 'a2']);
    expect(params.get('area')).toBe('Area & line');
    expect(params.get('plantId')).toBe('p1');
    expect(params.get('departmentId')).toBe('d1');
  });

  it('supports combined custom date filters and rejects reversed dates and invalid ISO weeks', () => {
    const custom = { ...base, period: 'custom' as const, since: '2025-01-01', until: '2025-01-31' };
    const params = reportFilterQuery(custom);
    expect(params.get('at')).toBeNull();
    expect(params.get('until')).toBe('2025-01-31');
    expect(() => reportFilterQuery({ ...custom, until: '2024-01-01' })).toThrow();
    expect(() => reportFilterQuery({ ...custom, since: '2025-02-30' })).toThrow();
    expect(() => reportFilterQuery({ ...base, year: 2025, week: 53 })).toThrow();
  });
});
