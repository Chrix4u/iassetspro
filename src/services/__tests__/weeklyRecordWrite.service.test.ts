import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * P0.1/P0.3 regression — the shared weekly-record WRITE service.
 * Mocked db boundary: every mutation surface (manual, autosave, bulk,
 * Excel import) delegates here, so these tests prove approved-record
 * protection once for all surfaces.
 */

vi.mock('@/lib/db', () => ({
  db: {
    asset: {
      findUnique: vi.fn(),
    },
    weeklyMachineOperatingRecord: {
      findUnique: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    weeklyRecordRevision: {
      count: vi.fn(),
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

import { writeWeeklyRecord, requestAuditedCorrection, validatePeriod, isoWeeksInYear, LOCKED_STATUSES } from '../weeklyRecordWrite.service';
import { db } from '@/lib/db';

const session = {
  userId: 'user-1', username: 'planner', fullName: 'Planner',
  roles: ['production_planner'], permissions: ['production_records.create', 'production_records.update'],
  createdAt: new Date(),
};

const ctx = { session, accessiblePlantIds: null };
const scopedCtx = { session, accessiblePlantIds: ['plant-a'] };

const asset = { id: 'a1', plantId: 'plant-a', departmentId: null, isActive: true, parentId: null, status: 'active' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.asset.findUnique).mockResolvedValue(asset as never);
});

describe('validatePeriod — ISO 52/53-week years (P0.2)', () => {
  it('accepts valid weeks', () => {
    expect(validatePeriod(2026, 51)).toBe(true);
    expect(validatePeriod(2020, 53)).toBe(true); // 2020 is a 53-week ISO year
    expect(validatePeriod(2019, 52)).toBe(true);
  });
  it('rejects invalid years/weeks', () => {
    expect(validatePeriod(2026, 0)).toBe(false);
    expect(validatePeriod(2026, 54)).toBe(false);
    expect(validatePeriod(1999, 10)).toBe(false);
    expect(validatePeriod(2026.5, 10)).toBe(false);
  });
  it('isoWeeksInYear returns 52 or 53 correctly', () => {
    // Known ISO long years: 2015, 2020, 2026, 2032; short years: 2019, 2021, 2025
    expect(isoWeeksInYear(2015)).toBe(53);
    expect(isoWeeksInYear(2020)).toBe(53);
    expect(isoWeeksInYear(2026)).toBe(53);
    expect(isoWeeksInYear(2032)).toBe(53);
    expect(isoWeeksInYear(2019)).toBe(52);
    expect(isoWeeksInYear(2021)).toBe(52);
    expect(isoWeeksInYear(2025)).toBe(52);
  });
});

describe('writeWeeklyRecord — authorization', () => {
  it('rejects actors without write permissions', async () => {
    const noPerm = { ...ctx, session: { ...session, permissions: [] } };
    const r = await writeWeeklyRecord(noPerm, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: 1440, st: 480, dt: 180 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('forbidden');
  });

  it('rejects assets outside the actor plant scope (cross-tenant isolation)', async () => {
    const r = await writeWeeklyRecord(scopedCtx, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: 1440, st: 480, dt: 180 });
    // asset.plantId = plant-a IS in scope → allowed; try plant-b asset:
    vi.mocked(db.asset.findUnique).mockResolvedValue({ ...asset, plantId: 'plant-b' } as never);
    const r2 = await writeWeeklyRecord(scopedCtx, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: 1440, st: 480, dt: 180 });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.failure.code).toBe('out_of_scope');
  });

  it('rejects a bad reporting period before any DB work', async () => {
    const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 54, action: 'save' }, { at: 100, st: 0, dt: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('bad_period');
    expect(db.asset.findUnique).not.toHaveBeenCalled();
  });
});

describe('writeWeeklyRecord — validation and submit rules', () => {
  it('rejects ST > AT and DT > ST (§6)', async () => {
    const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: 480, st: 500, dt: 100 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('validation');
  });

  it('submit requires all three primary fields (missing ≠ zero)', async () => {
    const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 51, action: 'submit' }, { at: 1440, st: null, dt: 180 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('missing_fields_for_submit');
  });

  it('save with all-null values is allowed (clearing a draft)', async () => {
    vi.mocked(db.$transaction).mockImplementation(async (fn) =>
      (fn as unknown as (tx: unknown) => Promise<never>)({
        weeklyMachineOperatingRecord: {
          findUnique: async () => null,
          create: async () => ({ id: 'rec-new', status: 'draft' }),
        },
      }),
    );
    const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: null, st: null, dt: null });
    expect(r.ok).toBe(true);
  });
});

describe('writeWeeklyRecord — approved/reconciled protection (P0.1 core)', () => {
  const lockedRecord = (status: string) => ({
    id: 'rec-1', status, plantId: 'plant-a',
    availableMinutes: 1440, totalStoppageMinutes: 480, productionRepairDowntimeMinutes: 180,
    remarks: null, evidence: null, plannedStoppageMinutes: null, unplannedStoppageMinutes: null,
  });

  it.each(LOCKED_STATUSES)('blocks a direct write to a %s record', async (status) => {
    vi.mocked(db.$transaction).mockImplementation(async (fn) =>
      (fn as unknown as (tx: unknown) => Promise<never>)({ weeklyMachineOperatingRecord: { findUnique: async () => lockedRecord(status) } }),
    );
    const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: 100, st: 0, dt: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('forbidden_status');
  });

  it('also blocks submit and therefore Excel import against approved records (same service path)', async () => {
    vi.mocked(db.$transaction).mockImplementation(async (fn) =>
      (fn as unknown as (tx: unknown) => Promise<never>)({ weeklyMachineOperatingRecord: { findUnique: async () => lockedRecord('approved') } }),
    );
    const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 51, action: 'submit' }, { at: 1440, st: 480, dt: 180 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('forbidden_status');
  });

  it('allows editing draft, returned and reopened records', async () => {
    for (const status of ['draft', 'returned', 'reopened']) {
      const rec = { ...lockedRecord(status), id: `rec-${status}` };
      vi.mocked(db.$transaction).mockImplementation(async (fn) =>
        (fn as unknown as (tx: unknown) => Promise<never>)({
          weeklyMachineOperatingRecord: {
            findUnique: async () => rec,
            update: async () => ({ id: rec.id, status: 'draft' }),
            updateMany: async () => ({ count: 1 }),
          },
        }),
      );
      const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: 1440, st: 480, dt: 180 });
      expect(r.ok).toBe(true);
    }
  });

  it('concurrency: approval that lands between load and save is detected in-transaction', async () => {
    // Client loaded the row as draft; by the time the transaction re-reads it,
    // another approver has approved it → blocked, not overwritten.
    vi.mocked(db.$transaction).mockImplementation(async (fn) =>
      (fn as unknown as (tx: unknown) => Promise<never>)({ weeklyMachineOperatingRecord: { findUnique: async () => lockedRecord('approved') } }),
    );
    const r = await writeWeeklyRecord(ctx, { assetId: 'a1', year: 2026, week: 51, action: 'save' }, { at: 1440, st: 480, dt: 180 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('forbidden_status');
  });
});

describe('requestAuditedCorrection — locked records require revisions (§7)', () => {
  it('creates a revision preserving ORIGINAL values, flags under investigation', async () => {
    const approved = {
      id: 'rec-9', status: 'approved', plantId: 'plant-a',
      availableMinutes: 1440, totalStoppageMinutes: 480, productionRepairDowntimeMinutes: 180,
    };
    vi.mocked(db.weeklyMachineOperatingRecord.findUnique).mockResolvedValue(approved as never);
    vi.mocked(db.weeklyRecordRevision.count).mockResolvedValue(0);
    vi.mocked(db.weeklyRecordRevision.create).mockResolvedValue({ id: 'rev-1' } as never);
    vi.mocked(db.weeklyMachineOperatingRecord.update).mockResolvedValue({} as never);

    const r = await requestAuditedCorrection(ctx, { assetId: 'a1', year: 2026, week: 51 }, {
      at: 1440, st: 480, dt: 90, reason: 'ST disputed — approved corrected value required',
    });
    expect(r.ok).toBe(true);
    const createArg = vi.mocked(db.weeklyRecordRevision.create).mock.calls[0][0] as unknown as { data: { changedFields: { original: unknown; proposed: unknown }; revision: number } };
    expect(createArg.data.revision).toBe(1);
    // ORIGINAL values preserved in revision history:
    expect(createArg.data.changedFields.original).toEqual({
      availableMinutes: 1440, totalStoppageMinutes: 480, productionRepairDowntimeMinutes: 180,
    });
    expect(createArg.data.changedFields.proposed).toEqual({
      availableMinutes: 1440, totalStoppageMinutes: 480, productionRepairDowntimeMinutes: 90,
    });
    // Record flagged under investigation:
    expect(db.weeklyMachineOperatingRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { reconciliationStatus: 'under_investigation' } }),
    );
  });

  it('rejects a correction without a reason', async () => {
    vi.mocked(db.weeklyMachineOperatingRecord.findUnique).mockResolvedValue({ id: 'rec-9', status: 'approved', plantId: 'plant-a' } as never);
    const r = await requestAuditedCorrection(ctx, { assetId: 'a1', year: 2026, week: 51 }, {
      at: 1, st: 0, dt: 0, reason: '  ',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('validation');
  });

  it('rejects audited corrections for still-editable records (use direct write instead)', async () => {
    vi.mocked(db.weeklyMachineOperatingRecord.findUnique).mockResolvedValue({ id: 'rec-9', status: 'draft', plantId: 'plant-a' } as never);
    const r = await requestAuditedCorrection(ctx, { assetId: 'a1', year: 2026, week: 51 }, {
      at: 1, st: 0, dt: 0, reason: 'x',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('forbidden_status');
  });
});
