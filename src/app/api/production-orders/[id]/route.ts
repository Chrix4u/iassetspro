import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { canWriteProductionPlant } from '@/lib/production-order-access';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope, canAccessPlantStrict } from '@/lib/plant-scope';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!hasPermission(session, 'production.view') && !isAdmin(session)) return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    const { id } = await params;

    const order = await db.productionOrder.findUnique({
      where: { id },
      include: {
        workCenter: { select: { id: true, code: true, name: true } },
      },
    });

    if (!order) {
      return NextResponse.json(
        { success: false, error: 'Production order not found' },
        { status: 404 }
      );
    }

    // IDOR protection: ensure user has access to this order's plant
    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess || !canAccessPlantStrict(plantScope, order.plantId)) {
      return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    }

    return NextResponse.json({ success: true, data: order });
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') return NextResponse.json({ success: false, error: 'Order changed; refresh and retry' }, { status: 409 });
    const message = 'Failed to load production order';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PUT(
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
    const body = await request.json().catch(() => null);

    const existing = await db.productionOrder.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Production order not found' },
        { status: 404 }
      );
    }

    const scope = await getPlantScope(request, session);
    if (!await canWriteProductionPlant(scope, session, existing.plantId)) return NextResponse.json({ success: false, error: 'Plant write access required' }, { status: 403 });
    if (!['draft', 'planned'].includes(existing.status)) return NextResponse.json({ success: false, error: 'Only draft or planned orders can be edited' }, { status: 409 });
    const allowedFields = ['title', 'description', 'priority', 'notes'];
    if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length || Object.keys(body).some(field => !allowedFields.includes(field))) return NextResponse.json({ success: false, error: 'Only order metadata can be edited here' }, { status: 400 });
    const updateData: {title?:string; description?:string|null; priority?:string; notes?:string|null} = {};
    if ('title' in body) { if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > 200) return NextResponse.json({ success:false,error:'Valid title required' },{status:400}); updateData.title=body.title.trim(); }
    if ('priority' in body) { if (!['low','medium','high','critical'].includes(body.priority)) return NextResponse.json({success:false,error:'Invalid priority'},{status:400}); updateData.priority=body.priority; }
    for (const field of ['description','notes'] as const) { if (field in body) { if (body[field] !== null && (typeof body[field] !== 'string' || body[field].length > 2000)) return NextResponse.json({success:false,error:'Invalid order text'},{status:400}); updateData[field]=body[field]; } }

    const updated = await db.$transaction(async tx => {
    const changed = await tx.productionOrder.update({
      where: { id, plantId: existing.plantId, status: existing.status, updatedAt: existing.updatedAt },
      data: updateData,
      include: {
        workCenter: { select: { id: true, code: true, name: true } },
      },
    });

    // Create audit log
    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'update',
        entityType: 'production_order',
        entityId: id,
        oldValues: JSON.stringify({ orderNumber: existing.orderNumber, status: existing.status }),
        newValues: JSON.stringify(updateData),
      },
    });

    return changed;
    });
    return NextResponse.json({ success: true, data: updated });
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') return NextResponse.json({ success: false, error: 'Order changed; refresh and retry' }, { status: 409 });
    const message = 'Failed to update production order';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!hasPermission(session, 'production.manage') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { id } = await params;

    const existing = await db.productionOrder.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Production order not found' },
        { status: 404 }
      );
    }

    const scope = await getPlantScope(request, session);
    if (!await canWriteProductionPlant(scope, session, existing.plantId)) return NextResponse.json({ success: false, error: 'Plant write access required' }, { status: 403 });
    if (!['draft', 'planned', 'released'].includes(existing.status)) return NextResponse.json({ success: false, error: 'Only orders not yet started can be cancelled' }, { status: 409 });
    // Cancel instead of hard delete
    const cancelled = await db.$transaction(async tx => {
    const changed = await tx.productionOrder.update({
      where: { id, plantId: existing.plantId, status: existing.status, updatedAt: existing.updatedAt },
      data: { status: 'cancelled' },
      include: {
        workCenter: { select: { id: true, code: true, name: true } },
      },
    });

    // Create audit log
    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'delete',
        entityType: 'production_order',
        entityId: id,
        oldValues: JSON.stringify({ orderNumber: existing.orderNumber, status: existing.status }),
        newValues: JSON.stringify({ status: 'cancelled' }),
      },
    });

    return changed;
    });
    return NextResponse.json({ success: true, data: cancelled });
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2025') return NextResponse.json({ success: false, error: 'Order changed; refresh and retry' }, { status: 409 });
    const message = 'Failed to cancel production order';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
