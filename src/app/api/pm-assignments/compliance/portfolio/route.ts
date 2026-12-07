import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getUnavailableOperationalModules } from '@/lib/module-access.server';
import { canAccessPlantStrict, getPlantScope } from '@/lib/plant-scope';
import { getPmPortfolioCompliance } from '@/services/pm/pmPortfolioCompliance.service';

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if ((!isAdmin(session) && !hasPermission(session, 'pm_schedules.view') && !hasPermission(session, 'pm_analytics.view')) || (await getUnavailableOperationalModules(['pm_schedules', 'assets'])).length) {
      return NextResponse.json({ success: false, error: 'PM reporting access denied' }, { status: 403 });
    }
    const scope = await getPlantScope(request, session);
    if (scope.denyAccess) {
      return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const plantId = String(searchParams.get('plantId') || '').trim();
    if (!plantId) {
      return NextResponse.json({ success: false, error: 'Plant is required' }, { status: 400 });
    }

    const plant = await db.plant.findUnique({
      where: { id: plantId },
      select: { id: true },
    });
    if (!plant) {
      return NextResponse.json({ success: false, error: 'Plant not found' }, { status: 404 });
    }
    if (!canAccessPlantStrict(scope, plant.id)) {
      return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    }

    const departmentId = String(searchParams.get('departmentId') || '').trim() || undefined;
    const windowDays = Number(searchParams.get('windowDays') || 30);
    const data = await getPmPortfolioCompliance({
      client: db,
      plantId,
      departmentId,
      windowDays,
    });

    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to load PM portfolio compliance',
      },
      { status: 500 },
    );
  }
}
