import { describe, expect, it } from 'vitest';
import { getModuleLicenseDisplay, getModuleLicenseTone } from '@/lib/module-license-display';

const now = Date.parse('2026-12-31T00:00:00Z');
const display = (validUntil: string | null, validFrom?: string) => getModuleLicenseDisplay({ isCore: false, validUntil, validFrom }, now);

describe('customer module license expiry display', () => {
  it('uses success green for current expiry, amber for near expiry, red for expired, with dark mode variants', () => {
    expect(getModuleLicenseTone('current')).toBe('text-emerald-700 dark:text-emerald-400');
    expect(getModuleLicenseTone('soon')).toBe('text-amber-700 dark:text-amber-400');
    expect(getModuleLicenseTone('scheduled')).toBe('text-amber-700 dark:text-amber-400');
    expect(getModuleLicenseTone('expired')).toBe('text-red-600 dark:text-red-400');
    for (const state of ['core', 'no-expiry', 'unknown'] as const) {
      expect(getModuleLicenseTone(state)).toBe('text-foreground');
    }
  });
  it('shows the real GTP expiry instant and rounded-up days remaining in UTC', () => {
    expect(display('2027-01-07T01:36:34Z')).toEqual({ state: 'soon', expiry: '7 Jan 2027, 01:36 UTC', detail: 'Expiring soon · 8 days remaining' });
  });
  it('distinguishes core, no expiry set, and invalid dates', () => {
    expect(getModuleLicenseDisplay({ isCore: true }, now)).toMatchObject({ state: 'core', expiry: 'Not applicable' });
    expect(display(null)).toMatchObject({ state: 'no-expiry', expiry: 'No expiry date set' });
    expect(display('invalid')).toMatchObject({ state: 'unknown', expiry: 'Unavailable' });
  });
  it('honors the inclusive validity boundary; one millisecond later is expired', () => {
    const expiry = '2026-12-31T00:00:00Z';
    expect(display(expiry)).toMatchObject({ state: 'soon', detail: 'Expires now' });
    expect(getModuleLicenseDisplay({ isCore: false, validUntil: expiry }, now + 1)).toMatchObject({ state: 'expired' });
    expect(display('2026-12-30T00:00:00Z').state).toBe('expired');
  });
  it('shows future start dates, 30-day warning, and normal longer validity', () => {
    expect(display('2027-02-01T00:00:00Z','2027-01-05T00:00:00Z')).toMatchObject({ state: 'scheduled', detail: 'Valid from 5 Jan 2027, 00:00 UTC' });
    expect(display('2027-01-30T00:00:00Z')).toMatchObject({ state: 'soon' });
    expect(display('2027-01-31T00:00:00Z')).toMatchObject({ state: 'current', detail: '31 days remaining' });
    expect(display('2026-12-31T01:00:00Z')).toMatchObject({ detail: 'Expiring soon · 1 day remaining' });
  });
});
