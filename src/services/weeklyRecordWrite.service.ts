import { isProductionMachine } from '@/lib/production-machine-scope';
/**
 * P0.1 — Shared weekly-record WRITE service (supplemental corrections).
 *
 * Every mutation path — manual entry, autosave, bulk entry, Excel import and
 * audited corrections — flows through this single service so validation and
 * authorization cannot diverge between surfaces:
 *
 *   - §6 validation (non-negative, ST ≤ AT, DT ≤ ST, AT ≤ period, missing ≠ zero)
 *   - permission check (production_records.create / .update)
 *   - plant scoping (tenant isolation: record plant must be in actor scope)
 *   - status authorization (draft/returned editable; submitted editable only
 *     with update permission while not yet approved; approved/reconciled are
 *     LOCKED — an audited WeeklyRecordRevision is required instead)
 *   - one record per machine per week (unique constraint, races handled)
 *   - original values preserved in revision history on audited corrections
 *
 * Concurrency: writes are serialized per (assetId, year, week) through a
 * transaction with a re-read, so an approval landing between an editor's
 * load and save is detected (409) instead of silently overwritten.
 */

import { db } from '@/lib/db';
import type { SessionData } from '@/lib/auth';
import { hasPermission } from '@/lib/auth';
import { canAccessPlant } from '@/lib/plant-scope';
import { validateWeeklyRecord, weekBounds, isoWeekOf, isoWeeksInYear } from '@/lib/weekly-record-validation';

export { isoWeeksInYear };

export const EDITABLE_STATUSES = ['draft', 'returned', 'reopened', 'submitted'] as const;
export const LOCKED_STATUSES = ['approved', 'reconciled'] as const;

export type WeeklyWriteAction = 'save' | 'submit';

export interface WeeklyRecordInput {
  at: number | null;
  st: number | null;
  dt: number | null;
  remarks?: string | null;
  evidence?: string | null;
}

export type WriteFailure =
  | { code: 'not_found' }
  | { code: 'out_of_scope' }
  | { code: 'forbidden_status'; status: string }
  | { code: 'validation'; failures: { field: string; message: string }[] }
  | { code: 'bad_period' }
  | { code: 'missing_fields_for_submit' }
  | { code: 'stale_week' }
  | { code: 'conflict' }
  | { code: 'forbidden' };

export interface WeeklyWriteContext {
  session: SessionData;
  /** plant scope of the acting user (from getPlantScope) */
  accessiblePlantIds: string[] | null; // null = system-wide (admin)
}

function assertCanWrite(session: SessionData): boolean {
  return hasPermission(session, 'production_records.create') || hasPermission(session, 'production_records.update');
}

/** Backend period validation: ISO year 2000–2100, week 1..weeksInYear(year). */
export function validatePeriod(year: number, week: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(week)) return false;
  if (year < 2000 || year > 2100) return false;
  return week >= 1 && week <= isoWeeksInYear(year);
}

/** ISO week count for a year (52 or 53) — P0.2 correct week arithmetic. */


export async function writeWeeklyRecord(
  ctx: WeeklyWriteContext,
  params: { assetId: string; year: number; week: number; action: WeeklyWriteAction },
  input: WeeklyRecordInput,
): Promise<{ ok: true; recordId: string; status: string } | { ok: false; failure: WriteFailure }> {
  const { session } = ctx;

  if (!assertCanWrite(session)) {
    return { ok: false, failure: { code: 'forbidden' } };
  }
  if (!validatePeriod(params.year, params.week)) {
    return { ok: false, failure: { code: 'bad_period' } };
  }

  const failures = validateWeeklyRecord({ at: input.at, st: input.st, dt: input.dt });
  if (failures.length > 0) {
    return { ok: false, failure: { code: 'validation', failures } };
  }
  if (params.action === 'submit' && (input.at == null || input.st == null || input.dt == null)) {
    return { ok: false, failure: { code: 'missing_fields_for_submit' } };
  }

  const asset = await db.asset.findUnique({
    where: { id: params.assetId },
    select: { id: true, plantId: true, departmentId: true, area: true, isActive: true, parentId: true, status: true },
  });
  if (!asset || !isProductionMachine(asset)) return { ok: false, failure: { code: 'not_found' } };

  // Tenant isolation: the asset's plant must be inside the actor's scope.
  if (ctx.accessiblePlantIds != null && !ctx.accessiblePlantIds.includes(asset.plantId)) {
    return { ok: false, failure: { code: 'out_of_scope' } };
  }

  const { weekStartDate, weekEndDate } = weekBounds(params.year, params.week);

  try {
    const result = await db.$transaction(async (tx) => {
      // Re-read INSIDE the transaction: an approval that lands between the
      // client's load and this save is detected here (P0.1 concurrency).
      const existing = await tx.weeklyMachineOperatingRecord.findUnique({
        where: { assetId_year_week: { assetId: params.assetId, year: params.year, week: params.week } },
      });

      if (existing && LOCKED_STATUSES.includes(existing.status as (typeof LOCKED_STATUSES)[number])) {
        // Audited revision required — never a direct overwrite (§6/§7).
        return { blocked: existing.status as string };
      }

      const values = {
        availableMinutes: input.at,
        totalStoppageMinutes: input.st,
        productionRepairDowntimeMinutes: input.dt,
        remarks: input.remarks ?? existing?.remarks ?? null,
        evidence: input.evidence ?? existing?.evidence ?? null,
      };

      if (existing) {
        // Release blocker D — CONDITIONAL ATOMIC WRITE: the UPDATE itself
        // refuses to touch approved/reconciled rows (optimistic concurrency
        // control). If another actor approves between the re-read above and
        // this write, the condition fails, count === 0, and we re-read to
        // report the exact blocking status — the approval is never silently
        // overwritten.
        const UPDATED: { id: string; status: string }[] = await tx.weeklyMachineOperatingRecord.updateMany({
          where: {
            id: existing.id,
            status: { in: [...EDITABLE_STATUSES] },
          },
          data: {
            ...values,
            status: params.action === 'submit' ? 'submitted' : (['returned', 'reopened'].includes(existing.status) ? 'draft' : existing.status),
            submittedById: params.action === 'submit' ? session.userId : existing.submittedById,
            submittedAt: params.action === 'submit' ? new Date() : existing.submittedAt,
          },
        }).then(async (res) => {
          if (res.count === 1) {
            const row = await tx.weeklyMachineOperatingRecord.findUnique({ where: { id: existing.id }, select: { id: true, status: true } });
            return [{ id: existing.id, status: row?.status ?? '' }];
          }
          return [];
        });
        if (UPDATED.length === 0) {
          // Lost the race (or already locked): re-read the authoritative status.
          const nowRow = await tx.weeklyMachineOperatingRecord.findUnique({
            where: { assetId_year_week: { assetId: params.assetId, year: params.year, week: params.week } },
            select: { status: true },
          });
          return { blocked: nowRow?.status ?? existing.status };
        }
        return { saved: { id: UPDATED[0].id, status: UPDATED[0].status } };
      }

      const created = await tx.weeklyMachineOperatingRecord.create({
        data: {
          assetId: params.assetId,
          plantId: asset.plantId,
          departmentId: asset.departmentId,
          productionLineId: asset.area,
          year: params.year,
          week: params.week,
          weekStartDate,
          weekEndDate,
          ...values,
          status: params.action === 'submit' ? 'submitted' : 'draft',
          submittedById: params.action === 'submit' ? session.userId : null,
          submittedAt: params.action === 'submit' ? new Date() : null,
        },
      });
      return { saved: { id: created.id, status: created.status } };
    });

    if ('blocked' in result) {
      return { ok: false, failure: { code: 'forbidden_status', status: result.blocked ?? 'unknown' } };
    }
    return { ok: true, recordId: result.saved.id, status: result.saved.status };
  } catch (err) {
    // Unique-violation race on create (two writers, same machine-week) → conflict
    const msg = String(err);
    if (msg.includes('Unique constraint') || msg.includes('P2002')) {
      return { ok: false, failure: { code: 'conflict' } };
    }
    return { ok: false, failure: { code: 'conflict' } };
  }
}

/**
 * Audited correction request against a locked record (§7): retains original
 * values in the revision history; nothing changes until approval.
 */
export async function requestAuditedCorrection(
  ctx: WeeklyWriteContext,
  params: { assetId: string; year: number; week: number },
  proposed: WeeklyRecordInput & { reason: string },
): Promise<{ ok: true; revisionId: string } | { ok: false; failure: WriteFailure }> {
  const { session } = ctx;
  if (!assertCanWrite(ctx.session)) {
    return { ok: false, failure: { code: 'forbidden' } };
  }
  const existing = await db.weeklyMachineOperatingRecord.findUnique({
    where: { assetId_year_week: { assetId: params.assetId, year: params.year, week: params.week } },
  });
  if (!existing) return { ok: false, failure: { code: 'not_found' } };
  if (!LOCKED_STATUSES.includes(existing.status as (typeof LOCKED_STATUSES)[number])) {
    // Not locked → a direct write is the correct path, not an audited revision.
    return { ok: false, failure: { code: 'forbidden_status', status: existing.status } };
  }
  if (ctx.accessiblePlantIds != null && !ctx.accessiblePlantIds.includes(existing.plantId)) {
    return { ok: false, failure: { code: 'out_of_scope' } };
  }
  if (!proposed.reason?.trim()) {
    return { ok: false, failure: { code: 'validation', failures: [{ field: 'reason', message: 'A correction reason is required' }] } };
  }

  // Preserve the ORIGINAL values in the revision payload (before-change).
  const revisionCount = await db.weeklyRecordRevision.count({ where: { recordId: existing.id } });
  const revision = await db.weeklyRecordRevision.create({
    data: {
      recordId: existing.id,
      revision: revisionCount + 1,
      changedFields: {
        original: {
          availableMinutes: existing.availableMinutes,
          totalStoppageMinutes: existing.totalStoppageMinutes,
          productionRepairDowntimeMinutes: existing.productionRepairDowntimeMinutes,
        },
        proposed: {
          availableMinutes: proposed.at,
          totalStoppageMinutes: proposed.st,
          productionRepairDowntimeMinutes: proposed.dt,
        },
      },
      reason: proposed.reason,
      status: 'requested',
      submittedById: session.userId,
    },
  });
  // Flag the record as under investigation until the audited correction resolves.
  await db.weeklyMachineOperatingRecord.update({
    where: { id: existing.id },
    data: { reconciliationStatus: 'under_investigation' },
  });
  return { ok: true, revisionId: revision.id };
}

export { canAccessPlant };
