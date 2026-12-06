import { installationAllowsModule, isRepairsPilot } from '@/lib/installation-profile';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { isControlPlaneCoreModule, isSystemModuleLicensed, isSystemModuleOperational, pickEffectiveCompanyModule } from '@/lib/module-access';

// Prevent any response caching — module states change dynamically
export const dynamic = 'force-dynamic';

// Only control-plane managers may browse inactive or unlicensed catalog entries.
// Ordinary users receive the operational registry needed for navigation.
export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const isAdm = isAdmin(session);
    const canManageCatalog = isAdm || hasPermission(session, 'modules.activate') || hasPermission(session, 'modules.manage');
    const now = new Date();

    const allModules = await db.systemModule.findMany({
      include: {
        companyModules: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const modules = allModules.filter(m => installationAllowsModule(m.code)
      && (canManageCatalog || isSystemModuleOperational(m, now)));

    // Collect all licensedBy user IDs to batch-fetch
    const picked = modules.map((m) => pickEffectiveCompanyModule(m.companyModules));
    const licensedByUserIds = picked
      .map((cm) => cm?.licensedBy)
      .filter((id): id is string => !!id);

    // Batch fetch all licensed-by users
    let licensedByUsers: Record<string, { id: string; fullName: string }> = {};
    if (licensedByUserIds.length > 0) {
      const users = await db.user.findMany({
        where: { id: { in: licensedByUserIds } },
        select: { id: true, fullName: true },
      });
      licensedByUsers = Object.fromEntries(users.map((u) => [u.id, { id: u.id, fullName: u.fullName }]));
    }

    const data = modules.map((m, idx) => {
      const companyModule = picked[idx];
      const isLicensed = isSystemModuleLicensed(m, now);
      return {
        id: m.id,
        code: m.code,
        name: m.name,
        description: m.description,
        version: m.version,
        // Normalize legacy DB rows: only actual platform/control-plane
        // modules are non-disableable core from the application's perspective.
        isCore: isControlPlaneCoreModule(m.code),
        isSystemLicensed: m.isSystemLicensed,
        isLicensed,
        isOperational: isSystemModuleOperational(m, now),
        licenseKey: isAdm ? m.licenseKey : null,
        validFrom: isAdm ? m.validFrom : null,
        validUntil: isAdm ? m.validUntil : null,
        // Company module activation status
        isEnabled: companyModule?.isEnabled ?? false,
        isActive: companyModule?.isActive ?? false,
        activationLocked: companyModule?.activationLocked ?? false,
        activatedAt: companyModule?.activatedAt ?? null,
        // Licensing fields
        licensedAt: companyModule?.licensedAt ?? null,
        licensedBy: companyModule?.licensedBy ?? null,
        licensedByUser: companyModule?.licensedBy
          ? licensedByUsers[companyModule.licensedBy] ?? null
          : null,
      };
    });

    return NextResponse.json({ success: true, data: data.map(m=>({...m, installationProfile: isRepairsPilot()?'repairs-pilot':'full'})) }, {headers:{'Cache-Control':'private, no-store'}});
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load modules';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
