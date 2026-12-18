import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope, canAccessPlantStrict } from '@/lib/plant-scope';

/**
 * Outage lifecycle advancement (§5 timestamps) — PATCH with a step and the
 * timestamp. Restoration ends the outage; production acceptance and closure
 * are later administrative steps. Repair interruption/resumption and all
 * other steps write only their canonical field.
 */

const STEPS = {
  acknowledge: 'acknowledgedAt',
  respond: 'maintenanceRespondedAt',
  work_order_created: 'workOrderCreatedAt',
  technician_assigned: 'technicianAssignedAt',
  repair_started: 'repairStartedAt',
  repair_interrupted: 'repairInterruptedAt',
  repair_resumed: 'repairResumedAt',
  technical_completion: 'technicalCompletionAt',
  restored: 'restoredAt',
  production_accepted: 'productionAcceptedAt',
  closed: 'closedAt',
} as const;

type Step = keyof typeof STEPS;

export async function PATCH(request: NextRequest) {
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
    const { id, step, at, notes } = body as { id: string; step: Step; at?: string; notes?: string };
    if (!id || !(step in STEPS)) {
      return NextResponse.json({ success: false, error: 'id and a valid step are required' }, { status: 400 });
    }

    const outage = await db.machineOutageEvent.findUnique({ where: { id } });
    if (!outage) {
      return NextResponse.json({ success: false, error: 'Outage event not found' }, { status: 404 });
    }
    if (!canAccessPlantStrict(plantScope, outage.plantId)) return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
    if (outage.status === 'cancelled' || outage.status === 'merged') {
      return NextResponse.json({ success: false, error: 'Outage event is not active' }, { status: 409 });
    }

    const when = at ? new Date(at) : new Date();
    if (Number.isNaN(when.getTime())) {
      return NextResponse.json({ success: false, error: 'Invalid timestamp' }, { status: 400 });
    }

    const field = STEPS[step];
    const patch: Record<string, unknown> = { [field]: when, updatedById: session.userId };

    if (step === 'restored') {
      patch.provisional = false;
      patch.status = 'restored_pending_acceptance';
    } else if (step === 'production_accepted') {
      patch.status = 'closed';
    } else if (step === 'closed') {
      patch.status = 'closed';
    }

    const updated = await db.machineOutageEvent.update({ where: { id }, data: patch });
    return NextResponse.json({ success: true, data: { id: updated.id, status: updated.status, [field]: when } });
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to update outage event' }, { status: 500 });
  }
}
