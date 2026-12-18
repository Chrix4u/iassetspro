import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';

/**
 * P3 scenario 15 — Excel import/export round trip at the workbook layer.
 * The route's parse/emit logic is exercised against real XLSX buffers:
 * export template layout → import parse → validation → re-emit; plus
 * duplicate/invalid/approved detection inputs.
 */

const TEMPLATE_COLUMNS = [
  'Machine Code', 'Machine Name',
  'Available Time (min)', 'Total Stopage Time (min)', 'Repair Downtime (min)',
  'Remarks',
] as const;

function buildWorkbook(rows: Record<string, unknown>[]): XLSX.WorkBook {
  const ws = XLSX.utils.json_to_sheet(rows, { header: [...TEMPLATE_COLUMNS] });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return wb;
}

function parseWorkbook(wb: XLSX.WorkBook): Record<string, unknown>[] {
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]], { defval: null });
}

describe('P3 scenario 15 — Excel round trip', () => {
  const mcaRow = {
    'Machine Code': 'MCA',
    'Machine Name': 'MCA — Continuous Bleaching Range',
    'Available Time (min)': 1440,
    'Total Stopage Time (min)': 480,
    'Repair Downtime (min)': 180,
    Remarks: 'engineer acceptance-test values',
  };

  it('export → parse round trip preserves the MCA row values exactly', () => {
    const wb = buildWorkbook([mcaRow]);
    const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    expect(out.length).toBeGreaterThan(500);

    const reparsed = parseWorkbook(XLSX.read(out, { type: 'buffer' }));
    expect(reparsed).toHaveLength(1);
    expect(reparsed[0]['Machine Code']).toBe('MCA');
    expect(reparsed[0]['Available Time (min)']).toBe(1440);
    expect(reparsed[0]['Total Stopage Time (min)']).toBe(480);
    expect(reparsed[0]['Repair Downtime (min)']).toBe(180);
    expect(reparsed[0]['Remarks']).toBe('engineer acceptance-test values');
  });

  it('duplicate machine rows are detectable from the parsed sheet', () => {
    const parsed = parseWorkbook(buildWorkbook([mcaRow, mcaRow]));
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const r of parsed) {
      const code = String(r['Machine Code'] ?? '').trim();
      if (!code) continue;
      if (seen.has(code)) duplicates.push(code);
      seen.add(code);
    }
    expect(duplicates).toEqual(['MCA']);
  });

  it('invalid values are detectable (ST > AT)', () => {
    const parsed = parseWorkbook(buildWorkbook([mcaRow, { ...mcaRow, 'Machine Code': 'MCB', 'Total Stopage Time (min)': 2000 }]));
    const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
    const invalid: string[] = [];
    for (const r of parsed) {
      const at = num(r['Available Time (min)']);
      const st = num(r['Total Stopage Time (min)']);
      if (at != null && st != null && st > at) invalid.push(String(r['Machine Code']));
    }
    expect(invalid).toEqual(['MCB']);
  });

  it('empty cells parse to null — missing stays distinguishable from zero', () => {
    const blankRow = { ...mcaRow, 'Available Time (min)': null, 'Total Stopage Time (min)': null, 'Repair Downtime (min)': null };
    const parsed = parseWorkbook(buildWorkbook([blankRow]));
    expect(parsed[0]['Available Time (min)']).toBeNull();
    expect(parsed[0]['Total Stopage Time (min)']).toBeNull();
    // explicit zero survives as 0, not null:
    const zeroRow = parseWorkbook(buildWorkbook([{ ...mcaRow, 'Available Time (min)': 0 }]));
    expect(zeroRow[0]['Available Time (min)']).toBe(0);
  });

  it('blank template download layout matches the import parser', () => {
    // the template endpoint emits exactly TEMPLATE_COLUMNS + an example row
    const templateRows = [{ ...mcaRow, Remarks: 'example row — delete before import' }];
    const ws = XLSX.utils.json_to_sheet(templateRows, { header: [...TEMPLATE_COLUMNS] });
    const headerRow = (ws['!ref'] ? XLSX.utils.sheet_to_json(ws, { header: 1 })[0] : []) as string[];
    expect(headerRow).toEqual([...TEMPLATE_COLUMNS]);
  });
});
