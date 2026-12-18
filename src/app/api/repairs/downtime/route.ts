import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, isAdmin, hasAnyPermission } from '@/lib/auth';
import { getPlantScope, applyPlantScope } from '@/lib/plant-scope';
import { Prisma } from '@prisma/client';
import { hasWorkOrderViewOverride } from '@/services/workOrderAccess.service';

// GET /api/repairs/downtime
export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!hasAnyPermission(session, ['downtime.view', 'work_orders.view', 'work_orders.view_own']) && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const workOrderId = searchParams.get('workOrderId');
    const assetId = searchParams.get('assetId');
    const category = searchParams.get('category');
    const impactLevel = searchParams.get('impactLevel');
    const status = searchParams.get('status'); // 'ongoing' (no endTime) | 'completed'
    const search = searchParams.get('search');
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '20', 10);

    const where: Record<string, unknown> = {};

    // Apply plant scope filter
    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess) return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    applyPlantScope(where, plantScope);
    if (workOrderId) where.workOrderId = workOrderId;
    if (assetId) where.assetId = assetId;
    if (category) where.category = category;
    if (impactLevel) where.impactLevel = impactLevel;
    if (status === 'ongoing') where.downtimeEnd = null;
    if (status === 'completed') where.downtimeEnd = { not: null };

    if (search) {
      where.OR = [
        { assetName: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { workOrder: { woNumber: { contains: search, mode: Prisma.QueryMode.insensitive } } },
      ];
    }

    // Keep downtime visibility aligned with canonical work-order relationship scope.
    // Basic work_orders.view is not a global grant; only explicit view-all/admin/
    // management override may bypass relationship scoping.
    if (!hasWorkOrderViewOverride(session)) {
      const relationshipScope = {
        OR: [
          { assignedTo: session.userId },
          { teamLeaderId: session.userId },
          { assignedSupervisorId: session.userId },
          { plannerId: session.userId },
          { teamMembers: { some: { userId: session.userId } } },
          { maintenanceRequest: { requestedBy: session.userId } },
        ],
      };
      where.workOrder = relationshipScope;
    }

    const [records, total] = await Promise.all([
      db.workOrderDowntime.findMany({
        where: Object.keys(where).length > 0 ? where : undefined,
        include: {
          workOrder: { select: { id: true, woNumber: true, title: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.workOrderDowntime.count({
        where: Object.keys(where).length > 0 ? where : undefined,
      }),
    ]);

    return NextResponse.json({ success: true, data: records, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load downtime records';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

// Compatibility route: all downtime writes use the canonical work-order rules.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (typeof body.workOrderId !== 'string' || !body.workOrderId.trim()) {
      return NextResponse.json({ success: false, error: 'workOrderId is required' }, { status: 400 });
    }
    if (body.durationMinutes != null && (!body.downtimeStart || !body.downtimeEnd)) {
      return NextResponse.json({ success: false, error: 'Actual breakdown and restoration timestamps are required for completed downtime' }, { status: 400 });
    }
    const forwarded = new NextRequest(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(body) });
    const { POST: recordDowntime } = await import('@/app/api/work-orders/[id]/downtime/route');
    return recordDowntime(forwarded, { params: Promise.resolve({ id: body.workOrderId }) });
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid downtime request' }, { status: 400 });
  }
}
