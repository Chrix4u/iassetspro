import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { requestAuditedCorrection } from '@/services/weeklyRecordWrite.service';

/**
 * Release blocker D — accessible correction-request workflow.
 *
 * POST /api/production-records/weekly/correction
 *   Any actor with production_records.update may REQUEST an audited
 *   correction against a locked (approved/reconciled) record. Originals are
 *   preserved in the revision payload; the record is flagged
 *   under_investigation; nothing changes until approval.
 *
 * GET /api/production-records/weekly/correction?year&week[&assetId]
 *   Lists correction requests for the week (planner/approver visibility).
 */

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
    if (!hasPermission(session, 'production_records.update')) {
      return json({ success: false, error: 'Forbidden — production_records.update required' }, 403);
    }

    const body = await request.json();
    const { assetId, year, week, proposed, reason } = body as {
      assetId: string;
      year: number;
      week: number;
      proposed: { at: number | null; st: number | null; dt: number | null };
      reason: string;
    };

    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }
    const result = await requestAuditedCorrection(
      {
        session,
        accessiblePlantIds: plantScope.isSystemWide ? null : plantScope.plantId ? [plantScope.plantId] : plantScope.accessiblePlantIds,
      },
      { assetId, year, week },
      { ...proposed, reason },
    );

    if (!result.ok) {
      const f = result.failure;
      const status =
        f.code === 'not_found' ? 404 :
        f.code === 'out_of_scope' || f.code === 'forbidden' ? 403 :
        f.code === 'validation' ? 400 : 400;
      return json({ success: false, error: f.code, failures: 'failures' in f ? f.failures : undefined }, status);
    }
    return json({ success: true, data: { revisionId: result.revisionId } });
  } catch {
    return json({ success: false, error: 'Correction request failed' }, 500);
  }
}

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
    if (!hasPermission(session, 'production_records.view')) {
      return json({ success: false, error: 'Forbidden — production_records.view required' }, 403);
    }

    const { searchParams } = new URL(request.url);
    const year = Number(searchParams.get('year'));
    const week = Number(searchParams.get('week'));
    if (!Number.isInteger(year) || !Number.isInteger(week) || week < 1 || week > 53) {
      return json({ success: false, error: 'year and week are required' }, 400);
    }

    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }
    const recordWhere: Record<string, unknown> = { year, week };
    if (plantScope?.plantId) recordWhere.plantId = plantScope.plantId;
    else if (!plantScope.isSystemWide) recordWhere.plantId = { in: plantScope.accessiblePlantIds };

    const revisions = await db.weeklyRecordRevision.findMany({
      where: {
        record: recordWhere,
        ...(searchParams.get('assetId') ? {} : {}),
      },
      include: {
        record: {
          select: { assetId: true, year: true, week: true, status: true, reconciliationStatus: true },
        },
      },
      orderBy: { submittedAt: 'desc' },
      take: 100,
    });

    return json({
      success: true,
      data: {
        corrections: revisions.map((r) => ({
          id: r.id,
          revision: r.revision,
          assetId: r.record.assetId,
          year: r.record.year,
          week: r.record.week,
          changedFields: r.changedFields,
          reason: r.reason,
          status: r.status,
          submittedById: r.submittedById,
          submittedAt: r.submittedAt,
          approvedById: r.approvedById,
          approvedAt: r.approvedAt,
          recordStatus: r.record.status,
          reconciliationStatus: r.record.reconciliationStatus,
        })),
      },
    });
  } catch {
    return json({ success: false, error: 'Failed to list corrections' }, 500);
  }
}
