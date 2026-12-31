import type { Prisma } from '@prisma/client';

const DAY_MS = 86_400_000;

/** This is a synthetic E2E-only policy, never a customer licensing operation. */
export function assertIsolatedPlatformE2eDatabase(env: Readonly<Record<string, string | undefined>>): string {
  if (env.CI !== 'true' || env.IASSETSPRO_PLATFORM_E2E_FIXTURE !== '1') {
    throw new Error('Explicit CI-only platform fixture authorization is required');
  }
  if (env.IASSETSPRO_DEPLOYMENT_PROFILE && env.IASSETSPRO_DEPLOYMENT_PROFILE !== 'full') {
    throw new Error('Refusing to change license fixtures for a non-full installation');
  }
  const raw = env.DATABASE_URL;
  if (!raw || !/^postgres(?:ql)?:\/\//i.test(raw)) {
    throw new Error('DATABASE_URL must identify the isolated platform PostgreSQL fixture');
  }
  const url = new URL(raw);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || decodeURIComponent(url.pathname) !== '/platform_e2e'
    || decodeURIComponent(url.username) !== 'platform_e2e'
    || url.searchParams.get('schema') !== 'public') {
    throw new Error('Refusing to modify any database other than the loopback platform_e2e fixture');
  }
  return raw;
}

/** Refresh only finite, already active, owner-assigned synthetic seed licenses. */
export function assignedPlatformFixtureLicenseWhere(now: Date): Prisma.SystemModuleWhereInput {
  return {
    isSystemLicensed: true,
    validUntil: { not: null },
    OR: [{ validFrom: null }, { validFrom: { lte: now } }],
    companyModules: { some: { companyId: '__default__', isActive: true, isEnabled: true, licensedAt: { not: null } } },
  };
}

export function platformFixtureLicenseExpiry(now: Date): Date {
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid fixture clock');
  return new Date(now.getTime() + 365 * DAY_MS);
}
