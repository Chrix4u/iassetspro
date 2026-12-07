import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteProductionPlant } from '@/lib/production-order-access';

/**
 * POST /api/production-orders/[id]/release
 *
 * Releases a planned production order (planned → released).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'production.update') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;
    const existing = await db.productionOrder.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Production order not found' }, { status: 404 });
    }

    const scope = await getPlantScope(request, session);
    if (!await canWriteProductionPlant(scope, session, existing.plantId)) return NextResponse.json({ success: false, error: 'Plant write access required' }, { status: 403 });

    if (existing.status !== 'planned') {
      return NextResponse.json(
        { success: false, error: `Cannot release an order in "${existing.status}" status. Only planned orders can be released.` },
        { status: 400 },
      );
    }

    const updated = await db.$transaction(async tx => {
    const changed = await tx.productionOrder.update({
      where: { id, plantId: existing.plantId, status: existing.status, updatedAt: existing.updatedAt },
      data: { status: 'released' },
      include: {
        workCenter: { select: { id: true, code: true, name: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'update',
        entityType: 'production_order',
        entityId: id,
        oldValues: JSON.stringify({ status: existing.status }),
        newValues: JSON.stringify({ status: 'released' }),
      },
    });

    return changed;
    });
    return NextResponse.json({ success: true, data: updated });
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') return NextResponse.json({ success: false, error: 'Order changed; refresh and retry' }, { status: 409 });
    const message = 'Failed to release production order';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
