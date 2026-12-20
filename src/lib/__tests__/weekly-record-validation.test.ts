import { describe, it, expect } from 'vitest';
import { validateWeeklyRecord, isSubmittable, canSubmitWeeklyRow, weekBounds, WEEK_MINUTES } from '../weekly-record-validation';

describe('validateWeeklyRecord — §6 supplemental rules', () => {
  it('accepts the MCA example values', () => {
    expect(validateWeeklyRecord({ at: 1440, st: 480, dt: 180 })).toEqual([]);
  });
  it('rejects negative AT/ST/DT', () => {
    expect(validateWeeklyRecord({ at: -1, st: 0, dt: 0 }).map((e) => e.field)).toContain('at');
    expect(validateWeeklyRecord({ at: 10, st: -1, dt: 0 }).map((e) => e.field)).toContain('st');
    expect(validateWeeklyRecord({ at: 10, st: 5, dt: -1 }).map((e) => e.field)).toContain('dt');
  });
  it('rejects ST exceeding AT', () => {
    expect(validateWeeklyRecord({ at: 480, st: 500, dt: 100 }).map((e) => e.field)).toContain('st');
  });
  it('rejects DT exceeding ST', () => {
    expect(validateWeeklyRecord({ at: 1440, st: 480, dt: 500 }).map((e) => e.field)).toContain('dt');
  });
  it('rejects AT exceeding the reporting period', () => {
    expect(validateWeeklyRecord({ at: WEEK_MINUTES + 1, st: 0, dt: 0 }).map((e) => e.field)).toContain('at');
  });
  it('null entries pass validation but are not submittable (missing ≠ zero)', () => {
    expect(validateWeeklyRecord({ at: null, st: null, dt: null })).toEqual([]);
    expect(isSubmittable({ at: null, st: 480, dt: 180 })).toBe(false);
    expect(isSubmittable({ at: 0, st: 0, dt: 0 })).toBe(true); // explicit zeros ARE submittable
  });
});

describe('weekBounds', () => {
  it('ISO 2026-W51 = 2026-12-14 → 2026-12-20 (Mon→Sun)', () => {
    const { weekStartDate, weekEndDate } = weekBounds(2026, 51);
    expect(weekStartDate.toISOString().slice(0, 10)).toBe('2026-12-14');
    expect(weekEndDate.toISOString().slice(0, 10)).toBe('2026-12-20');
  });
});


describe('weekly row submission eligibility', () => {
  const row = {locked: false, recordStatus: 'draft'};
  const valid = {at: 1440, st: 480, dt: 180};
  it('allows only editable records with valid complete inputs', () => {
    for (const recordStatus of ['missing', 'draft', 'returned', 'reopened']) expect(canSubmitWeeklyRow({...row, recordStatus}, valid)).toBe(true);
    for (const recordStatus of ['submitted', 'approved', 'reconciled']) expect(canSubmitWeeklyRow({...row, recordStatus}, valid)).toBe(false);
    expect(canSubmitWeeklyRow({...row, locked: true}, valid)).toBe(false);
  });
  it('rejects blank, partial, invalid and non-finite records but permits explicit zero', () => {
    for (const draft of [{at:null, st:null, dt:null}, {...valid, dt:null}, {...valid, st:1500}, {...valid, dt:500}, {...valid, at:NaN}, {...valid, dt:-1}]) expect(canSubmitWeeklyRow(row, draft)).toBe(false);
    expect(canSubmitWeeklyRow(row, {at:0, st:0, dt:0})).toBe(true);
  });
});
