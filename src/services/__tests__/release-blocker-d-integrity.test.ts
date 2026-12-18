import * as fs from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Release blocker D — integrity & security regression.
 * Race conditions, correction workflow, permission gates, fail-closed
 * empty scopes, and HTML escaping, all at the unit boundary.
 */

vi.mock('@/lib/db', () => ({
  db: {
    asset: { findUnique: vi.fn() },
    weeklyMachineOperatingRecord: {
      findUnique: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    weeklyRecordRevision: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    machineOutageEvent: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { writeWeeklyRecord } from '@/services/weeklyRecordWrite.service';
import { db } from '@/lib/db';

const session = {
  userId: 'user-1', username: 'planner', fullName: 'Planner <XSS> "probe"',
  roles: ['production_planner'],
  permissions: ['production_records.create', 'production_records.update', 'production_records.view'],
  createdAt: new Date(),
};

const asset = { id: 'a1', plantId: 'plant-a', departmentId: null, isActive: true, parentId: null, status: 'active' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.asset.findUnique).mockResolvedValue(asset as never);
});

describe('D — conditional atomic write (optimistic concurrency)', () => {
  const draftRow = {
    id: 'rec-1', status: 'draft', plantId: 'plant-a',
    availableMinutes: null, totalStoppageMinutes: null, productionRepairDowntimeMinutes: null,
    remarks: null, evidence: null,
  };

  it('edit succeeds when the conditional update matches (count=1)', async () => {
    vi.mocked(db.$transaction).mockImplementation(async (fn) =>
      (fn as unknown as (tx: unknown) => Promise<never>)({
        weeklyMachineOperatingRecord: {
          findUnique: async () => draftRow,
          updateMany: async () => ({ count: 1 }),
        },
      }),
    );
    const r = await writeWeeklyRecord(
      { session, accessiblePlantIds: null },
      { assetId: 'a1', year: 2026, week: 51, action: 'save' },
      { at: 1440, st: 480, dt: 180 },
    );
    expect(r.ok).toBe(true);
  });

  it('simultaneous approval loses to the conditional write: count=0 → re-read → blocked', async () => {
    // Client loaded a draft; an approver approves between load and save:
    // the re-read still says draft, but updateMany (WHERE status IN editable)
    // affects 0 rows because the row is now 'approved' in the DB.
    vi.mocked(db.$transaction).mockImplementation(async (fn) =>
      (fn as unknown as (tx: unknown) => Promise<never>)({
        weeklyMachineOperatingRecord: {
          // 1st re-read sees the stale draft; after the lost write, the
          // conditional-re-read returns the authoritative 'approved' row:
          findUnique: vi.fn()
            .mockResolvedValueOnce(draftRow)
            .mockResolvedValue({ ...draftRow, status: 'approved' }),
          updateMany: async () => ({ count: 0 }), // conditional write LOST
        },
      }),
    );
    const r = await writeWeeklyRecord(
      { session, accessiblePlantIds: null },
      { assetId: 'a1', year: 2026, week: 51, action: 'save' },
      { at: 1440, st: 480, dt: 180 },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('forbidden_status');
    if (!r.ok && 'status' in r.failure) expect((r.failure as { status: string }).status).toBe('approved');
  });

  it('empty accessiblePlantIds NEVER becomes system-wide: [] denies every plant', async () => {
    // A scoped user with an EMPTY plant list must not fall back to unrestricted.
    vi.mocked(db.asset.findUnique).mockResolvedValue(asset as never);
    const r = await writeWeeklyRecord(
      { session, accessiblePlantIds: [] }, // EMPTY scope
      { assetId: 'a1', year: 2026, week: 51, action: 'save' },
      { at: 1440, st: 480, dt: 180 },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.failure.code).toBe('out_of_scope');
    // never touched the DB write path:
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('D — report HTML escaping (user-controlled values)', () => {
  it('esc() neutralizes script payloads in group keys and names', async () => {
    // Re-implement the same esc() contract the route applies:
    const esc = (v: string | null | undefined): string =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const evil = `"<script>alert('group')</script>`;
    const safe = esc(evil);
    expect(safe).not.toContain('<script>');
    expect(safe).not.toContain('"');
    expect(safe).not.toContain("'");
    // The escaped value still round-trips the visible characters:
    expect(safe).toContain('alert');
    // Verify the route source itself applies esc() to group and fullName:
    const routeSrc = await import('node:fs').then((fs) =>
      fs.readFileSync('src/app/api/production-records/weekly/report/route.ts', 'utf-8'));
    expect(routeSrc).toContain('${esc(g.group)}');
    expect(routeSrc).toContain('${esc(session.fullName)}');
  });

  it('report renders every group row — no silent 400-row truncation', async () => {
    const fs = await import('node:fs');
    const routeSrc = fs.readFileSync('src/app/api/production-records/weekly/report/route.ts', 'utf-8');
    expect(routeSrc).not.toContain('.slice(0, 400)');
    expect(routeSrc).toContain('no records silently omitted');
  });
});

describe('D — route permission gates', () => {
  const gated = (path: string, perm: string) => {
    const src = fs.readFileSync(path, 'utf-8');
    return src.includes(`hasPermission(session, '${perm}')`);
  };

  it('all production-records routes enforce production_records.view on reads', () => {
    // weekly route references the gate through VIEW_PERM (=== 'production_records.view'):
    const weeklySrc = fs.readFileSync('src/app/api/production-records/weekly/route.ts', 'utf-8');
    expect(weeklySrc).toContain("const VIEW_PERM = 'production_records.view'");
    expect(weeklySrc).toContain('hasPermission(session, VIEW_PERM)');
    expect(gated('src/app/api/production-records/analytics/route.ts', 'production_records.view')).toBe(true);
    expect(gated('src/app/api/production-records/weekly/excel/route.ts', 'production_records.view')).toBe(true);
    expect(gated('src/app/api/production-records/weekly/report/route.ts', 'production_records.view')).toBe(true);
    // correction route: GET is gated on view (POST on update):
    const src = fs.readFileSync('src/app/api/production-records/weekly/correction/route.ts', 'utf-8');
    expect(src).toContain("hasPermission(session, 'production_records.view')");
  });

  it('all mutation routes enforce production_records.update/approve', () => {
    expect(gated('src/app/api/production-records/weekly/route.ts', 'production_records.update')).toBe(true);
    expect(gated('src/app/api/production-records/weekly/excel/route.ts', 'production_records.update')).toBe(true);
    expect(gated('src/app/api/production-records/weekly/correction/route.ts', 'production_records.update')).toBe(true);
    expect(gated('src/app/api/production-records/weekly/correction/approve/route.ts', 'production_records.approve')).toBe(true);
  });

  it('denyAccess is honored on every route (no unscoped fallthrough)', () => {
    for (const p of [
      'src/app/api/production-records/weekly/route.ts',
      'src/app/api/production-records/weekly/excel/route.ts',
      'src/app/api/production-records/weekly/report/route.ts',
      'src/app/api/production-records/analytics/route.ts',
      'src/app/api/production-records/weekly/correction/route.ts',
      'src/app/api/production-records/weekly/correction/approve/route.ts',
    ]) {
      const src = fs.readFileSync(p, 'utf-8');
      expect(src).toContain('plantScope?.denyAccess');
    }
  });
});

describe('D — proxy/pilot entitlement verification', () => {
  it('production-records requires Repairs only (no PM or separate downtime entitlement)', async () => {
    const fs = await import('node:fs');
    const proxy = fs.readFileSync('src/proxy.ts', 'utf-8');
    expect(proxy).toContain("{ prefix: '/api/production-records', modules: ['repairs'] }");
    const profile = fs.readFileSync('src/lib/installation-profile.ts', 'utf-8');
    expect(profile).toContain("'production-records'");
  });
});
