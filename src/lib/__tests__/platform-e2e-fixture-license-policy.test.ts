import { describe, expect, it } from 'vitest';
import { assertIsolatedPlatformE2eDatabase, assignedPlatformFixtureLicenseWhere, platformFixtureLicenseExpiry } from '../../../scripts/platform-e2e-fixture-license-policy';

const DATABASE_URL = 'postgresql://platform_e2e:fixture@127.0.0.1:5432/platform_e2e?schema=public';
const allowed = { DATABASE_URL, CI: 'true', IASSETSPRO_PLATFORM_E2E_FIXTURE: '1' };

describe('guarded platform E2E license fixture policy', () => {
  it('accepts only the expressly authorized loopback platform fixture', () => {
    expect(assertIsolatedPlatformE2eDatabase(allowed)).toBe(DATABASE_URL);
    for (const env of [
      { ...allowed, CI: 'false' },
      { ...allowed, IASSETSPRO_PLATFORM_E2E_FIXTURE: '0' },
      { ...allowed, IASSETSPRO_DEPLOYMENT_PROFILE: 'repairs-pilot' },
      { ...allowed, DATABASE_URL: DATABASE_URL.replace('127.0.0.1','production.invalid') },
      { ...allowed, DATABASE_URL: DATABASE_URL.replace('/platform_e2e?', '/iassetspro?') },
      { ...allowed, DATABASE_URL: DATABASE_URL.replace('platform_e2e:fixture','postgres:fixture') },
      { ...allowed, DATABASE_URL: DATABASE_URL.replace('schema=public','schema=customer') },
      { ...allowed, DATABASE_URL: undefined },
    ]) expect(() => assertIsolatedPlatformE2eDatabase(env)).toThrow();
  });
  it('refreshes only previously assigned active finite licenses and derives validity from the fixture clock', () => {
    const now = new Date('2026-12-31T17:00:00Z');
    expect(assignedPlatformFixtureLicenseWhere(now)).toEqual({
      isSystemLicensed: true, validUntil: { not: null },
      OR: [{ validFrom: null }, { validFrom: { lte: now } }],
      companyModules: { some: { companyId: '__default__', isActive: true, isEnabled: true, licensedAt: { not: null } } },
    });
    expect(platformFixtureLicenseExpiry(now).toISOString()).toBe('2027-12-31T17:00:00.000Z');
    expect(platformFixtureLicenseExpiry(new Date('2030-01-01')).toISOString()).toBe('2031-01-01T00:00:00.000Z');
    expect(() => platformFixtureLicenseExpiry(new Date('invalid'))).toThrow();
  });
});
