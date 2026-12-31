import { PrismaClient } from '@prisma/client';

import { assertIsolatedPlatformE2eDatabase, assignedPlatformFixtureLicenseWhere, platformFixtureLicenseExpiry } from './platform-e2e-fixture-license-policy';

const MODULE_CODES = ['condition_monitoring','risk_assessment','oee','energy','training','shift_management'];
const DEFAULT_COMPANY_ID = '__default__';
const REQUIRED_SEEDED_CODES = ['assets', 'pm_schedules', 'repairs', 'production', 'work_orders'];
const fixtureDatabaseUrl = assertIsolatedPlatformE2eDatabase(process.env);

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createAdapter } = require('../src/lib/create-postgres-adapter');
const db = new PrismaClient({ adapter: createAdapter(fixtureDatabaseUrl) });

async function main(): Promise<void> {
  const now = new Date();

  await db.$transaction(async (tx) => {
    // The demo seed uses a static license date (2026-12-31). A fresh platform
    // CI fixture must retain its original assigned access regardless of calendar year.
    // Do not activate any additional modules or modify production seed/license code.
    const refreshed = await tx.systemModule.updateMany({
      where: assignedPlatformFixtureLicenseWhere(now),
      data: { validUntil: platformFixtureLicenseExpiry(now) },
    });
    const operational = await tx.systemModule.findMany({
      where: {
        code: { in: REQUIRED_SEEDED_CODES },
        isSystemLicensed: true,
        validUntil: { gte: now },
        OR: [{ validFrom: null }, { validFrom: { lte: now } }],
        companyModules: { some: { companyId: DEFAULT_COMPANY_ID, isActive: true, isEnabled: true, licensedAt: { not: null } } },
      },
      select: { code: true },
    });
    const missing = REQUIRED_SEEDED_CODES.filter(code => !operational.some(module => module.code === code));
    if (missing.length) throw new Error('Synthetic platform fixture missing assigned licenses: ' + missing.join(', '));
    console.log('Refreshed ' + refreshed.count + ' already assigned finite platform fixture license windows.');

    for (const MODULE_CODE of MODULE_CODES) {
    const systemModule = await tx.systemModule.findUnique({
      where: { code: MODULE_CODE },
      select: { id: true },
    });

    if (!systemModule) {
      throw new Error(`Seeded system module ${MODULE_CODE} is missing`);
    }

    await tx.systemModule.update({
      where: { id: systemModule.id },
      data: {
        isSystemLicensed: true,
        validFrom: now,
        validUntil: null,
      },
    });

    await tx.companyModule.upsert({
      where: {
        systemModuleId_companyId: {
          systemModuleId: systemModule.id,
          companyId: DEFAULT_COMPANY_ID,
        },
      },
      create: {
        systemModuleId: systemModule.id,
        companyId: DEFAULT_COMPANY_ID,
        isActive: true,
        isEnabled: true,
        licensedAt: now,
        licensedBy: 'platform-e2e-fixture',
        activatedAt: now,
        activatedBy: 'platform-e2e-fixture',
      },
      update: {
        isActive: true,
        isEnabled: true,
        licensedAt: now,
        licensedBy: 'platform-e2e-fixture',
        activatedAt: now,
        activatedBy: 'platform-e2e-fixture',
      },
    });
    }
  });

  console.log(`Enabled ${MODULE_CODES.join(', ')} only for the guarded platform E2E fixture.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
