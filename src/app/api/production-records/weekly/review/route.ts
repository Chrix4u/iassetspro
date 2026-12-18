import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { loadEngineeringOutages } from '@/services/engineeringOutageSource.service';
import { computeMachineDowntimeInPeriod } from '@/lib/period-analytics';
import { classifyReconciliation, engineeringExceedsStoppage } from '@/lib/reconciliation-engine';
import { isSubmittable, validateWeeklyRecord, weekBounds } from '@/lib/weekly-record-validation';
import { validatePeriod } from '@/services/weeklyRecordWrite.service';

const reply = (status: number, error: string) => NextResponse.json({ success: false, error }, { status });

/** Initial review of a submitted weekly record, not a correction of a locked record. */
export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return reply(401, 'Not authenticated');
    if (!hasPermission(session, 'production_records.approve')) return reply(403, 'Approval permission required');
    const scope = await getPlantScope(request, session);
    if (scope.denyAccess || scope.accessLevel === 'read' || scope.accessLevel === 'none') return reply(403, 'Plant access denied');
    const { assetId, year, week, decision, reason } = await request.json();
    if (typeof assetId !== 'string' || !validatePeriod(year, week) || !['approve', 'return'].includes(decision)) return reply(400, 'Invalid review request');
    if (decision === 'return' && (typeof reason !== 'string' || !reason.trim() || reason.length > 2000)) return reply(400, 'A return reason is required');
    const record = await db.weeklyMachineOperatingRecord.findUnique({ where: { assetId_year_week: { assetId, year, week } } });
    if (!record) return reply(404, 'Weekly record not found');
    if (!scope.isSystemWide) {
      const allowed = scope.plantId ? [scope.plantId] : scope.accessiblePlantIds;
      if (!allowed.includes(record.plantId)) return reply(403, 'Plant access denied');
      if (!scope.plantId) {
        const grant = await db.userPlant.findFirst({ where: { userId: session.userId, plantId: record.plantId, accessLevel: { in: ['write', 'admin'] } } });
        if (!grant) return reply(403, 'Plant write access required');
      }
    }
    if (record.status !== 'submitted') return reply(409, 'Only submitted records can be reviewed');
    if (record.submittedById === session.userId) return reply(403, 'A different authorized reviewer must review the submission');
    const input = { at: record.availableMinutes, st: record.totalStoppageMinutes, dt: record.productionRepairDowntimeMinutes };
    const { weekStartDate } = weekBounds(year, week);
    const until = new Date(weekStartDate.getTime() + 7 * 86400000);
    const asOf = new Date();
    const outages = await loadEngineeringOutages([assetId], weekStartDate, until, asOf);
    const eng = computeMachineDowntimeInPeriod(outages, { since: weekStartDate, until }, asOf).get(assetId);
    const dtE = eng?.downtimeMinutes ?? 0;
    const nf = eng?.failureCount ?? 0;
    const recon = classifyReconciliation({ productionMinutes: input.dt, engineeringMinutes: dtE, engineeringProvisional: eng?.hasOpenOutage ?? false, productionRecordSubmitted: true });
    if (decision === 'approve') {
      if (!isSubmittable(input) || validateWeeklyRecord(input).length) return reply(409, 'Record is incomplete or invalid');
      if (eng?.hasOpenOutage || engineeringExceedsStoppage(input.st, dtE) || recon.status !== 'matched') {
        return reply(409, 'Downtime must match and engineering outages must be closed before normal approval; return discrepancies for investigation');
      }
    }
    const changed = await db.$transaction(async tx => {
      const claim = await tx.weeklyMachineOperatingRecord.updateMany({
        where: { id: record.id, status: 'submitted', updatedAt: record.updatedAt },
        data: { status: decision === 'approve' ? 'approved' : 'returned',
          approvedById: decision === 'approve' ? session.userId : null,
          approvedAt: decision === 'approve' ? asOf : null,
          reconciliationStatus: recon.status,
          engineeringDowntimeMinutes: dtE, engineeringFailureCount: nf,
          downtimeVarianceMinutes: recon.varianceMinutes },
      });
      if (claim.count !== 1) return false;
      const revision = await tx.weeklyRecordRevision.aggregate({ where: { recordId: record.id }, _max: { revision: true } });
      await tx.weeklyRecordRevision.create({ data: {
        recordId: record.id, revision: (revision._max.revision ?? 0) + 1,
        changedFields: { review: decision, production: input, engineeringDowntimeMinutes: dtE, engineeringFailureCount: nf, varianceMinutes: recon.varianceMinutes },
        reason: decision === 'approve' ? 'Initial weekly record approval' : reason.trim(),
        status: decision === 'approve' ? 'approved' : 'rejected',
        submittedById: record.submittedById ?? session.userId, approvedById: session.userId, approvedAt: asOf,
      } });
      return true;
    });
    if (!changed) return reply(409, 'Record changed during review; reload and review again');
    return NextResponse.json({ success: true, data: { status: decision === 'approve' ? 'approved' : 'returned' } });
  } catch {
    return reply(500, 'Weekly review failed');
  }
}
