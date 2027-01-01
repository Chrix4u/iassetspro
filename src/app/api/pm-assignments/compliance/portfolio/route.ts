import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getUnavailableOperationalModules } from '@/lib/module-access.server';
import { canAccessPlantStrict, getPlantScope } from '@/lib/plant-scope';
import { getPmPortfolioCompliance } from '@/services/pm/pmPortfolioCompliance.service';
import { buildPmPortfolioComplianceCsv } from '@/lib/pm-portfolio-compliance-csv';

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
    const csvExport = searchParams.get('format') === 'csv';
    const data = await getPmPortfolioCompliance({
      client: db,
      plantId,
      departmentId,
      windowDays,
      ...(csvExport ? { includeCycles: true } : {}),
    });

    if (csvExport) {
      const filename = `iassetspro-pm-compliance-${data.window.days}d-${data.window.end.slice(0, 10)}.csv`;
      return new NextResponse(buildPmPortfolioComplianceCsv(data, plantId, departmentId), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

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
