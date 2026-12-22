import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/production-records/analytics/route';
import type { NextRequest } from 'next/server';

const stubs = vi.hoisted(() => ({
  findMachines: vi.fn(),
  findRecords: vi.fn(),
  outages: vi.fn(),
  getScope: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ db: {
  asset: { findMany: stubs.findMachines },
  weeklyMachineOperatingRecord: { findMany: stubs.findRecords },
} }));
vi.mock('@/lib/auth', () => ({ getSession: () => ({ roles: ['production_manager'] }), hasPermission: () => true }));
vi.mock('@/lib/plant-scope', () => ({ getPlantScope: stubs.getScope }));
vi.mock('@/services/engineeringOutageSource.service', () => ({ loadEngineeringOutages: stubs.outages }));

const request = (query: string) => ({ url: 'http://localhost/api/production-records/analytics?' + query } as NextRequest);
const machine = (id: string, plantId: string, departmentId: string, area: string) => ({
  id, plantId, departmentId, area, assetTag: id.toUpperCase(), name: id,
  plant: { name: plantId }, department: { name: departmentId },
});

beforeEach(() => {
  vi.clearAllMocks();
  stubs.getScope.mockResolvedValue({ accessiblePlantIds: ['P1', 'P2'], plantId: null, isSystemWide: false });
  stubs.findMachines.mockResolvedValue([machine('m1', 'P1', 'D1', 'Line 1'), machine('m2', 'P2', 'D2', 'Line 2')]);
  stubs.findRecords.mockResolvedValue([]);
  stubs.outages.mockResolvedValue([]);
});

describe('Machine Performance Reports endpoint', () => {
  it('rejects a requested plant outside permission scope before querying assets', async () => {
    const res = await GET(request('plantId=OTHER'));
    expect(res.status).toBe(403);
    expect(stubs.findMachines).not.toHaveBeenCalled();
  });

  it('keeps authorized sibling options and applies the same asset and plant restrictions to calculations', async () => {
    const res = await GET(request('period=week&year=2025&week=6&plantId=P1&departmentId=D1&area=Line+1&assetId=m1&includeFilterOptions=1'));
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.period.label).toBe('2025-W06');
    expect(data.filterOptions.machines.map((m: { id: string }) => m.id)).toEqual(['m1', 'm2']);
    expect(stubs.findMachines.mock.calls[0][0].where.plantId).toEqual({ in: ['P1', 'P2'] });
    expect(stubs.findRecords.mock.calls[0][0].where).toMatchObject({
      assetId: { in: ['m1'] }, plantId: 'P1', departmentId: 'D1', productionLineId: 'Line 1',
    });
    expect(stubs.outages.mock.calls[0][0]).toEqual(['m1']);
    expect(stubs.outages.mock.calls[0][4]).toEqual({ plantId: 'P1', departmentId: 'D1' });
  });
});
