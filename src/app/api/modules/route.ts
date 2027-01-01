import { installationAllowsModule, isRepairsPilot } from '@/lib/installation-profile';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {buildRenewalRequestItems} from '@/lib/module-renewal-request';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { isControlPlaneCoreModule, isSystemModuleLicensed, isSystemModuleOperational, pickEffectiveCompanyModule } from '@/lib/module-access';

// Prevent any response caching — module states change dynamically
export const dynamic = 'force-dynamic';

// The default registry remains fail-closed for navigation. The explicit activation
// catalog also shows current-company owner-assigned licenses outside their validity window.
export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const isAdm = isAdmin(session);
    const canManageCatalog = isAdm || hasPermission(session, 'modules.manage');
    const activationView = request.nextUrl.searchParams.get('view') === 'activation';
    const canViewLicenseCatalog = activationView && (canManageCatalog || hasPermission(session, 'system_settings.view'));
    const renewalRequestsEnabled = activationView && canManageCatalog && process.env.IASSETSPRO_MODULE_RENEWALS_ENABLED === 'true';
    const now = new Date();

    const allModules = await db.systemModule.findMany({
      include: {
        companyModules: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const modules = allModules.filter(m => {
      if (!installationAllowsModule(m.code)) return false;
      if (canViewLicenseCatalog) {
        const local = pickEffectiveCompanyModule(m.companyModules);
        // Never expose the unlicensed vendor catalog, revoked licenses, or another company's rows.
        return isControlPlaneCoreModule(m.code)
          || (m.isSystemLicensed === true && local?.isActive === true && Boolean(local.licensedAt));
      }
      return canManageCatalog ? isSystemModuleLicensed(m, now) : isSystemModuleOperational(m, now);
    });

    const picked = modules.map(m => pickEffectiveCompanyModule(m.companyModules));

    const data = modules.map((m, idx) => {
      const companyModule = picked[idx];
      const isLicensed = isSystemModuleLicensed(m, now);
      let renewalEligible = false;
      if (renewalRequestsEnabled) {
        try { buildRenewalRequestItems([m.id], [m]); renewalEligible = true; } catch { /* ineligible */ }
      }
      return {
        id: m.id,
        renewalEligible,
        renewalRequestsEnabled,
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
        licenseKey: null,
        validFrom: isAdm || canViewLicenseCatalog ? m.validFrom : null,
        validUntil: isAdm || canViewLicenseCatalog ? m.validUntil : null,
        // Company module activation status
        isEnabled: companyModule?.isEnabled ?? false,
        isActive: companyModule?.isActive ?? false,
        activationLocked: companyModule?.activationLocked ?? false,
        activatedAt: companyModule?.activatedAt ?? null,
        // Licensing fields
        licensedAt: companyModule?.licensedAt ?? null,
        licensedBy: null,
        licensedByUser: null,
      };
    });

    return NextResponse.json({ success: true, data: data.map(m=>({...m, installationProfile: isRepairsPilot()?'repairs-pilot':'full'})) }, {headers:{'Cache-Control':'private, no-store'}});
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load modules';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
