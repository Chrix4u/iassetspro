import { describe, expect, it } from 'vitest';
import { buildPmPortfolioComplianceCsv } from '@/lib/pm-portfolio-compliance-csv';
import type { PmPortfolioComplianceResult } from '@/services/pm/pmPortfolioCompliance.service';

const data: PmPortfolioComplianceResult = {
  window: { days: 30, start: '2026-12-01T00:00:00Z', end: '2026-12-31T00:00:00Z' },
  summary: { maturedCycles: 0, completed: 0, openOverdue: 0, missed: 0, completionCompliancePct: null, machinesWithMaturedCycles: 0, machinesWithOpenOverdue: 0 },
  departments: [], machines: [], oldestOpenOverdue: [], cycles: [],
};

describe('PM portfolio compliance CSV', () => {
  it('includes scope and zero denominator even for an empty report', () => {
    const csv = buildPmPortfolioComplianceCsv(data, 'plant-1', 'dept-1');
    expect(csv).toContain('"Summary","plant-1","dept-1","2026-12-01T00:00:00Z","2026-12-31T00:00:00Z","30","0","0","0","0",""');
    const rows = csv.trim().split('\r\n');
    expect(rows).toHaveLength(2);
    expect(rows[0].split(',')).toHaveLength(rows[1].split(',').length);
  });

  it('refuses missing or truncated evidence instead of generating a misleading file', () => {
    expect(() => buildPmPortfolioComplianceCsv({ ...data, cycles: undefined }, 'plant-1')).toThrow();
    expect(() => buildPmPortfolioComplianceCsv({ ...data, summary: { ...data.summary, maturedCycles: 1 } }, 'plant-1')).toThrow();
  });
});
