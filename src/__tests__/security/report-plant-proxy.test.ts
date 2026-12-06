import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockGetSessionAsync, mockGetUnavailableOperationalModules, mockFindWorkOrder } = vi.hoisted(() => ({
  mockGetSessionAsync: vi.fn(),
  mockGetUnavailableOperationalModules: vi.fn(),
  mockFindWorkOrder: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getSessionAsync: mockGetSessionAsync,
}));

vi.mock('@/lib/module-access.server', () => ({
  getUnavailableOperationalModules: mockGetUnavailableOperationalModules,
}));

vi.mock('@/lib/db', () => ({ db: { workOrder: { findUnique: mockFindWorkOrder } } }));

import proxy, { requiredModulesForApiPath, resolveEffectivePlantId } from '@/proxy';

function request(path: string, plantHeader?: string): NextRequest {
  const headers = new Headers({ authorization: 'Bearer valid-token' });
  if (plantHeader) headers.set('X-Plant-ID', plantHeader);
  return new NextRequest(`http://localhost${path}`, { headers });
}

function setSession(permissions: string[], roles = ['maintenance_planner']) {
  mockGetSessionAsync.mockResolvedValue({
    userId: 'user-1',
    username: 'user1',
    fullName: 'Multi Plant User',
    roles,
    permissions,
    createdAt: new Date('2026-09-01T00:00:00Z'),
  });
}

describe('reporting proxy security', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setSession(['reports.view']);
    mockGetUnavailableOperationalModules.mockResolvedValue([]);
    mockFindWorkOrder.mockResolvedValue(null);
  });


  describe('public first-run setup', () => {
    it('allows first-admin setup without an existing bearer token', async () => {
      const response = await proxy(new NextRequest('http://localhost/api/setup/first-admin'));

      expect(response.status).toBe(200);
      expect(mockGetSessionAsync).not.toHaveBeenCalled();
      expect(mockGetUnavailableOperationalModules).not.toHaveBeenCalled();
    });
  });
  describe('module availability gate', () => {
    it('maps primary and composite APIs to their required modules', () => {
      expect(requiredModulesForApiPath('/api/work-orders/wo-1')).toEqual(['work_orders']);
      expect(requiredModulesForApiPath('/api/inventory')).toEqual(['inventory']);
      expect(requiredModulesForApiPath('/api/repairs/material-requests')).toEqual(['repairs', 'inventory']);
      expect(requiredModulesForApiPath('/api/repairs/tool-transfers/transfer-1')).toEqual(['repairs', 'tools']);
      expect(requiredModulesForApiPath('/api/repairs/reports/detailed')).toEqual(['repairs', 'reports']);
      expect(requiredModulesForApiPath('/api/reports/maintenance/export')).toEqual(['reports', 'work_orders', 'maintenance_requests']);
      expect(requiredModulesForApiPath('/api/pm-schedules/meter-sources')).toEqual(['pm_schedules']);
      expect(requiredModulesForApiPath('/api/meter-readings')).toEqual(['meter_readings']);
      expect(requiredModulesForApiPath('/api/users')).toEqual([]);
    });

    it.each(['/api/v1/digital-twins', '/api/smart-anatomy/models/example/file', '/api/reliability/metrics', '/api/simulation/run'])(
      'enforces Digital Twin licensing for %s even for administrators', async (path) => {
        setSession([], ['admin']);
        expect(requiredModulesForApiPath(path)).toEqual(['digital_twin']);
        mockGetUnavailableOperationalModules.mockResolvedValue(['digital_twin']);
        const denied = await proxy(request(path));
        expect(denied.status).toBe(403);
        expect((await denied.json()).unavailableModules).toEqual(['digital_twin']);
        mockGetUnavailableOperationalModules.mockResolvedValue([]);
        expect((await proxy(request(path))).status).toBe(200);
      },
    );

    it('rewrites asset-scoped meter reads to the PM source route when the standalone meter module is unavailable', async () => {
      mockGetUnavailableOperationalModules.mockImplementation(async (modules: string[]) =>
        modules.includes('meter_readings') ? ['meter_readings'] : [],
      );

      const response = await proxy(request('/api/meter-readings?assetId=asset-1', 'plant-a'));

      expect(response.status).toBe(200);
      expect(response.headers.get('x-middleware-rewrite')).toContain('/api/pm-schedules/meter-sources?assetId=asset-1');
      expect(response.headers.get('x-middleware-request-x-session-verified')).toBe('1');
      expect(response.headers.get('x-middleware-request-x-plant-id')).toBe('plant-a');
      expect(mockGetUnavailableOperationalModules).toHaveBeenCalledWith(['meter_readings']);
      expect(mockGetUnavailableOperationalModules).toHaveBeenCalledWith(['pm_schedules']);
    });

    it('keeps the full meter collection gated when only PM is licensed', async () => {
      mockGetUnavailableOperationalModules.mockImplementation(async (modules: string[]) =>
        modules.includes('meter_readings') ? ['meter_readings'] : [],
      );

      const response = await proxy(request('/api/meter-readings'));
      const body = await response.json();

      expect(response.status).toBe(403);
      expect(body.unavailableModules).toEqual(['meter_readings']);
      expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    });

    it('never rewrites meter writes through the PM read-only fallback', async () => {
      mockGetUnavailableOperationalModules.mockImplementation(async (modules: string[]) =>
        modules.includes('meter_readings') ? ['meter_readings'] : [],
      );
      const headers = new Headers({
        authorization: 'Bearer valid-token',
        'X-Plant-ID': 'plant-a',
      });

      const response = await proxy(new NextRequest('http://localhost/api/meter-readings?assetId=asset-1', {
        method: 'POST',
        headers,
      }));

      expect(response.status).toBe(403);
      expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    });

    it('blocks authenticated requests before the route when a required module is unavailable', async () => {
      mockGetUnavailableOperationalModules.mockResolvedValue(['work_orders']);

      const response = await proxy(request('/api/work-orders/wo-1'));
      const body = await response.json();

      expect(response.status).toBe(403);
      expect(body.unavailableModules).toEqual(['work_orders']);
      expect(mockGetUnavailableOperationalModules).toHaveBeenCalledWith(['work_orders']);
      expect(mockFindWorkOrder).not.toHaveBeenCalled();
    });

    it('blocks a PM work-order subresource after the primary module passes', async () => {
      mockFindWorkOrder.mockResolvedValue({ type: 'preventive', pmScheduleId: 'pm-1' });
      mockGetUnavailableOperationalModules.mockImplementation(async (modules: string[]) => modules.includes('pm_schedules') ? ['pm_schedules'] : []);
      const response = await proxy(request('/api/work-orders/wo-1/time-logs'));
      expect(response.status).toBe(403);
      expect(mockFindWorkOrder).toHaveBeenCalledOnce();
      expect(mockGetUnavailableOperationalModules).toHaveBeenCalledWith(['pm_schedules']);
    });

    it('checks composite resource modules together', async () => {
      mockGetUnavailableOperationalModules.mockResolvedValue(['inventory']);

      const response = await proxy(request('/api/repairs/material-requests'));
      const body = await response.json();

      expect(response.status).toBe(403);
      expect(body.unavailableModules).toEqual(['inventory']);
      expect(mockGetUnavailableOperationalModules).toHaveBeenCalledWith(['repairs', 'inventory']);
    });

    it('does not expose module state to unauthenticated protected requests', async () => {
      const response = await proxy(new NextRequest('http://localhost/api/work-orders'));

      expect(response.status).toBe(401);
      expect(mockGetUnavailableOperationalModules).not.toHaveBeenCalled();
    });

    it('requires PM to be operational even for the configured internal cron secret', async () => {
      mockGetUnavailableOperationalModules.mockResolvedValue(['pm_schedules']);
      const previous = process.env.PM_CRON_SECRET;
      process.env.PM_CRON_SECRET = 'test-pm-cron-secret';
      try {
        const headers = new Headers({ 'x-pm-cron-secret': 'test-pm-cron-secret' });
        const response = await proxy(new NextRequest('http://localhost/api/pm-schedules/check-due', { headers }));

        expect(response.status).toBe(403);
        expect(mockGetUnavailableOperationalModules).toHaveBeenCalledWith(['pm_schedules']);
      } finally {
        if (previous === undefined) delete process.env.PM_CRON_SECRET;
        else process.env.PM_CRON_SECRET = previous;
      }
    });
  });

  describe('maintenance reporting plant normalization', () => {
    it('uses the explicit X-Plant-ID header ahead of a query fallback', () => {
      expect(resolveEffectivePlantId(
        request('/api/reports/maintenance?plantId=plant-b', 'plant-a'),
      )).toBe('plant-a');
    });

    it('promotes maintenance report plantId query into the validated plant signal', () => {
      expect(resolveEffectivePlantId(
        request('/api/reports/maintenance?plantId=plant-b'),
      )).toBe('plant-b');
    });

    it('also protects the maintenance export endpoint', () => {
      expect(resolveEffectivePlantId(
        request('/api/reports/maintenance/export?format=xlsx&plantId=plant-c'),
      )).toBe('plant-c');
    });

    it('does not promote arbitrary plantId query parameters on unrelated APIs', () => {
      expect(resolveEffectivePlantId(
        request('/api/assets?plantId=plant-z'),
      )).toBeNull();
    });

    it('forwards the promoted report plant as X-Plant-ID to downstream route handling', async () => {
      const response = await proxy(
        request('/api/reports/maintenance?plantId=plant-b'),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('x-middleware-request-x-plant-id')).toBe('plant-b');
      expect(response.headers.get('x-middleware-request-x-user-plant-id')).toBe('plant-b');
    });
  });

  describe('legacy Repairs reporting permissions', () => {
    it('blocks detailed JSON reports when the user has no report-view capability', async () => {
      setSession([]);

      const response = await proxy(request('/api/repairs/reports/detailed?format=json'));
      const body = await response.json();

      expect(response.status).toBe(403);
      expect(body.error).toContain('reports.view');
    });

    it('allows detailed JSON reports for report viewers', async () => {
      setSession(['reports.view']);

      const response = await proxy(request('/api/repairs/reports/detailed?format=json'));

      expect(response.status).toBe(200);
    });

    it('blocks detailed XLSX exports for view-only users', async () => {
      setSession(['reports.view']);

      const response = await proxy(request('/api/repairs/reports/detailed?format=xlsx'));
      const body = await response.json();

      expect(response.status).toBe(403);
      expect(body.error).toContain('reports.export');
    });

    it('allows detailed XLSX exports for explicit report exporters', async () => {
      setSession(['reports.export']);

      const response = await proxy(request('/api/repairs/reports/detailed?format=xlsx'));

      expect(response.status).toBe(200);
    });

    it('rejects unsupported detailed-report formats instead of treating them as XLSX', async () => {
      setSession(['reports.export']);

      const response = await proxy(request('/api/repairs/reports/detailed?format=csv'));
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error).toContain('json or xlsx');
    });

    it('blocks legacy aggregate PDF exports for view-only users', async () => {
      setSession(['reports.view']);

      const response = await proxy(request('/api/repairs/reports?type=lifecycle&format=pdf'));
      const body = await response.json();

      expect(response.status).toBe(403);
      expect(body.error).toContain('reports.export');
    });

    it('allows legacy aggregate PDF exports to reach the route for report exporters', async () => {
      setSession(['reports.export']);

      const response = await proxy(request('/api/repairs/reports?type=lifecycle&format=pdf'));

      expect(response.status).toBe(200);
    });

    it('allows administrators regardless of explicit report permissions', async () => {
      setSession([], ['admin']);

      const response = await proxy(request('/api/repairs/reports/detailed?format=xlsx'));

      expect(response.status).toBe(200);
    });
  });
});
