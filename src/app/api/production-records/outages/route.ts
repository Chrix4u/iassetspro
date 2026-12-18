import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope, getPlantFilterWhere, canAccessPlantStrict } from '@/lib/plant-scope';
import { computeOutageDowntime } from '@/lib/outage-downtime';

/**
 * Machine outage events API (§5). POST records canonical lifecycle
 * timestamps; PATCH advances one lifecycle step (acknowledge, respond,
 * start repair, interrupt, resume, technical completion, restoration,
 * production acceptance, closure). Downtime is derived via interval union
 * — never WO creation → administrative closure.
 */

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'production_records.view') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess) return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    const { searchParams } = new URL(request.url);
    const assetId = searchParams.get('assetId') ?? undefined;
    const since = searchParams.get('since');

    const outages = await db.machineOutageEvent.findMany({
      where: {
        ...getPlantFilterWhere(plantScope),
        ...(assetId ? { assetId } : {}),
        ...(since ? { occurredAt: { gte: new Date(since) } } : {}),
      },
      include: { asset: { select: { assetTag: true, name: true } } },
      orderBy: { occurredAt: 'desc' },
      take: 200,
    });

    const union = computeOutageDowntime(
      outages.map((o) => ({
        occurredAt: o.occurredAt,
        restoredAt: o.restoredAt,
        isPlanned: o.isPlanned,
        operationalRepair: o.operationalRepair,
        provisional: o.provisional,
      })),
    );

    return NextResponse.json({
      success: true,
      data: {
        outages: outages.map((o) => ({
          id: o.id,
          asset: o.asset,
          title: o.title,
          status: o.status,
          provisional: o.provisional,
          isPlanned: o.isPlanned,
          operationalRepair: o.operationalRepair,
          occurredAt: o.occurredAt,
          reportedAt: o.reportedAt,
          acknowledgedAt: o.acknowledgedAt,
          maintenanceRespondedAt: o.maintenanceRespondedAt,
          workOrderCreatedAt: o.workOrderCreatedAt,
          technicianAssignedAt: o.technicianAssignedAt,
          repairStartedAt: o.repairStartedAt,
          repairInterruptedAt: o.repairInterruptedAt,
          repairResumedAt: o.repairResumedAt,
          technicalCompletionAt: o.technicalCompletionAt,
          restoredAt: o.restoredAt,
          productionAcceptedAt: o.productionAcceptedAt,
          closedAt: o.closedAt,
          failureClassified: o.failureClassified,
          outageMinutesTotal: o.outageMinutesTotal,
        })),
        union: {
          totalCalendarMinutes: union.totalCalendarMinutes,
          provisionalMinutes: union.provisionalMinutes,
          weeks: union.weeks,
        },
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to load outage events' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'production_records.create') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess || plantScope.accessLevel === 'read') return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    const body = await request.json();
    const { assetId, occurredAt, title, isPlanned, operationalRepair, maintenanceRequestId } = body as {
      assetId: string;
      occurredAt: string;
      title: string;
      isPlanned?: boolean;
      operationalRepair?: boolean;
      maintenanceRequestId?: string;
    };

    if (!assetId || !occurredAt || !title) {
      return NextResponse.json({ success: false, error: 'assetId, occurredAt and title are required' }, { status: 400 });
    }
    const when = new Date(occurredAt);
    if (Number.isNaN(when.getTime()) || when.getTime() > Date.now() + 60_000) {
      return NextResponse.json({ success: false, error: 'Invalid breakdown occurrence timestamp' }, { status: 400 });
    }

    const asset = await db.asset.findUnique({
      where: { id: assetId },
      select: { id: true, plantId: true, departmentId: true },
    });
    if (!asset) {
      return NextResponse.json({ success: false, error: 'Machine not found' }, { status: 404 });
    }

    if (!canAccessPlantStrict(plantScope, asset.plantId)) return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });

    const created = await db.machineOutageEvent.create({
      data: {
        assetId,
        plantId: asset.plantId,
        departmentId: asset.departmentId,
        occurredAt: when,
        reportedAt: new Date(), // recorded at reporting time by the reporter
        title,
        isPlanned: Boolean(isPlanned),
        operationalRepair: Boolean(operationalRepair),
        provisional: true, // until restoration recorded
        status: 'open',
        createdById: session.userId,
      },
    });
    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to create outage event' }, { status: 500 });
  }
}
