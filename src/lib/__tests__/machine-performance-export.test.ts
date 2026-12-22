import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createMachinePerformancePdf, createMachinePerformanceWorkbook, renderMachinePerformancePrint, type MachinePerformanceExportData } from '../machine-performance-export';

const data: MachinePerformanceExportData = {
  period: { kind: 'custom', label: 'Fixture range', since: '2025-01-01T00:00:00.000Z', until: '2025-03-01T00:00:00.000Z' },
  units: 'minutes (canonical); failure rate per 100 operating minutes',
  attributionRule: 'Use the selected period and assigned machines',
  fleet: { dtETotal: 180, otTotal: 960, nfTotal: 3, mtbf: 320, mttr: 60, availabilityPct: 84.21 },
  completion: { expected: 1, submitted: 1, approved: 1, incomplete: 0, outstanding: 0 },
  unresolvedDiscrepancies: 0,
  hasProvisionalEngineeringData: false,
  groups: [{ group: '<MCA & raw>', machines: 1, dtETotal: 180, otTotal: 960, nfTotal: 3, mtbf: 320, mttr: 60, availabilityPct: 84.21, incomplete: 0, outstandingDiscrepancies: 0, provisional: false }],
  downtimeRanking: [{ assetTag: '=MCA', dtE: 180, nf: 3, provisional: false }],
};

describe('Machine Performance report export', () => {
  it('writes the chosen period and same grouped totals and ranking as report data', () => {
    const book = XLSX.read(createMachinePerformanceWorkbook(data, 'machine'), { type: 'buffer' });
    expect(book.SheetNames).toEqual(['Summary', 'Groups', 'Downtime ranking']);
    expect(XLSX.utils.sheet_to_csv(book.Sheets.Summary)).toContain('2025-01-01');
    expect(XLSX.utils.sheet_to_csv(book.Sheets.Summary)).toContain('84.21');
    expect(XLSX.utils.sheet_to_csv(book.Sheets.Groups)).toContain('<MCA & raw>');
    expect(XLSX.utils.sheet_to_csv(book.Sheets.Groups)).toContain('180');
    expect(book.Sheets['Downtime ranking'].A2).toMatchObject({ t: 's', v: '=MCA' });
    expect(book.Sheets['Downtime ranking'].A2.f).toBeUndefined();
  });

  it('renders only filtered report data and safely escapes names in the printable view', () => {
    const html = renderMachinePerformancePrint(data, 'machine');
    expect(html).toContain('2025-01-01');
    expect(html).toContain('84.21');
    expect(html).toContain('&lt;MCA &amp; raw&gt;');
    expect(html).not.toContain('<MCA & raw>');
    expect(html).toContain('Print / Save as PDF');
  });

  it('preserves empty filtered selections rather than substituting unrelated data', () => {
    const empty = { ...data, groups: [], downtimeRanking: [] };
    const book = XLSX.read(createMachinePerformanceWorkbook(empty, 'line'), { type: 'buffer' });
    expect(XLSX.utils.sheet_to_json(book.Sheets.Groups)).toEqual([]);
    expect(renderMachinePerformancePrint(empty, 'line')).toContain('No groups in this selection.');
  });
});


it('returns an actual direct PDF and paginates long filtered breakdowns', async () => {
  const grouped = {
    ...data, groups: Array.from({ length: 70 }, (_, i) => ({ ...data.groups[0], group: 'Machine Group ' + i })),
  };
  const pdf = await createMachinePerformancePdf(grouped, 'machine');
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(2);
  expect(pdf.length).toBeGreaterThan(3000);
});
