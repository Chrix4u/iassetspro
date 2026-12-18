import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { validateWeeklyRecord } from '@/lib/weekly-record-validation';

/**
 * Release blocker D — correction APPROVAL workflow.
 *
 * POST /api/production-records/weekly/correction/approve
 *   { revisionId, decision: 'approved' | 'rejected' }
 *
 * Requires production_records.approve (or production_records.reconcile for
 * reconciled records). Approval APPLIES the proposed values to the record
 * (the audited path — original → proposed is now visible in the revision
 * history), sets approvedById/approvedAt, and clears under_investigation.
 * Rejection records the decision and applies nothing. The apply step is a
 * CONDITIONAL write: only the exact revision being approved flips it, so two
 * approvers racing cannot double-apply.
 */

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);

    if (
      !hasPermission(session, 'production_records.approve') &&
      !hasPermission(session, 'production_records.reconcile')
    ) {
      return json({ success: false, error: 'Forbidden — production_records.approve or .reconcile required' }, 403);
    }

    const body = await request.json();
    const { revisionId, decision } = body as { revisionId: string; decision: 'approved' | 'rejected' };
    if (revisionId == null || !['approved', 'rejected'].includes(decision)) {
      return json({ success: false, error: 'revisionId and decision (approved|rejected) are required' }, 400);
    }

    const revision = await db.weeklyRecordRevision.findUnique({
      where: { id: revisionId },
      include: { record: { select: { id: true, status: true, plantId: true } } },
    });
    if (!revision) return json({ success: false, error: 'not_found' }, 404);

    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }
    if (!plantScope.isSystemWide) {
      const allowed = plantScope.plantId ? [plantScope.plantId] : plantScope.accessiblePlantIds;
      if (allowed.length === 0 || !allowed.includes(revision.record.plantId)) {
        return json({ success: false, error: 'out_of_scope' }, 403);
      }
    }

    if (revision.status !== 'requested') {
      return json({ success: false, error: 'conflict', detail: `Correction already ${revision.status}` }, 409);
    }

    // Approve the revision CONDITIONALLY (only while still 'requested'):
    const claim = await db.weeklyRecordRevision.updateMany({
      where: { id: revisionId, status: 'requested' },
      data: { status: decision, approvedById: session.userId, approvedAt: new Date() },
    });
    if (claim.count !== 1) {
      return json({ success: false, error: 'conflict', detail: 'Correction already decided by another approver' }, 409);
    }

    if (decision === 'rejected') {
      // Nothing applied; release the under-investigation flag.
      await db.weeklyMachineOperatingRecord.update({
        where: { id: revision.record.id },
        data: { reconciliationStatus: 'pending' },
      });
      return json({ success: true, data: { revisionId, decision: 'rejected', applied: false } });
    }

    // Apply the proposed values (audited: original→proposed recorded earlier).
    const proposed = (revision.changedFields as { proposed?: { availableMinutes?: number | null; totalStoppageMinutes?: number | null; productionRepairDowntimeMinutes?: number | null } })?.proposed;
    if (!proposed) {
      return json({ success: false, error: 'validation', detail: 'Revision payload missing proposed values' }, 400);
    }
    const failures = validateWeeklyRecord({
      at: proposed.availableMinutes ?? null,
      st: proposed.totalStoppageMinutes ?? null,
      dt: proposed.productionRepairDowntimeMinutes ?? null,
    });
    if (failures.length > 0) {
      // Approval must not apply invalid values: revert the claim to requested.
      await db.weeklyRecordRevision.update({
        where: { id: revisionId },
        data: { status: 'requested', approvedById: null, approvedAt: null },
      });
      return json({ success: false, error: 'validation', failures }, 400);
    }

    const applied = await db.weeklyMachineOperatingRecord.update({
      where: { id: revision.record.id },
      data: {
        availableMinutes: proposed.availableMinutes ?? null,
        totalStoppageMinutes: proposed.totalStoppageMinutes ?? null,
        productionRepairDowntimeMinutes: proposed.productionRepairDowntimeMinutes ?? null,
        reconciliationStatus: 'approved_exception',
      },
    });
    return json({
      success: true,
      data: {
        revisionId,
        decision: 'approved',
        applied: true,
        recordId: applied.id,
        recordStatus: applied.status,
      },
    });
  } catch {
    return json({ success: false, error: 'Correction approval failed' }, 500);
  }
}
