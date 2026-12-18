import { describe, expect, it } from 'vitest';
import { WEEKLY_METRIC_LABELS, weeklyMetricHeading, readWeeklyInputCell } from '@/lib/weekly-reporting-labels';

describe('weekly reporting terminology', () => {
  it('uses the engineer-approved primary labels', () => {
    expect(WEEKLY_METRIC_LABELS.at.label).toBe('Total Available Time (AT)');
    expect(WEEKLY_METRIC_LABELS.st.label).toBe('Total Stoppages (ST)');
    expect(WEEKLY_METRIC_LABELS.dtP.label).toBe('Production Downtime (DT-P)');
    expect(WEEKLY_METRIC_LABELS.dtE.label).toBe('Engineering Downtime (DT-E)');
    expect(WEEKLY_METRIC_LABELS.nf.label).toBe('Number of Failures (NF)');
  });
  it('retains units and explicit frequency units', () => {
    expect(weeklyMetricHeading('mtbf')).toBe('Mean Time Between Failures (MTBF) — min');
    expect(weeklyMetricHeading('failRate')).toContain('failures per 100 operating minutes');
    expect(weeklyMetricHeading('nf')).toBe('Number of Failures (NF)');
  });
  it('reads the new exported headings exactly', () => {
    const row = { [weeklyMetricHeading('at')]: 1440, [weeklyMetricHeading('st')]: 480, [weeklyMetricHeading('dtP')]: 180 };
    expect(['at','st','dtP'].map(key => readWeeklyInputCell(row, key as 'at' | 'st' | 'dtP'))).toEqual([1440, 480, 180]);
  });
  it('accepts existing Excel templates including the misspelled old heading', () => {
    const row = { 'Available Time (min)': 1440, 'Total Stopage Time (min)': 480, 'Repair Downtime (min)': 180 };
    expect(readWeeklyInputCell(row, 'at')).toBe(1440);
    expect(readWeeklyInputCell(row, 'st')).toBe(480);
    expect(readWeeklyInputCell(row, 'dtP')).toBe(180);
    expect(readWeeklyInputCell({ 'Total Stoppage Time (min)': 480 }, 'st')).toBe(480);
  });
  it('preserves explicit zero and blank values, never silently substitutes a legacy value', () => {
    expect(readWeeklyInputCell({ [weeklyMetricHeading('at')]: 0, 'Available Time (min)': 1440 }, 'at')).toBe(0);
    expect(readWeeklyInputCell({ [weeklyMetricHeading('at')]: null, 'Available Time (min)': 1440 }, 'at')).toBeNull();
    expect(readWeeklyInputCell({}, 'at')).toBeUndefined();
  });
});
