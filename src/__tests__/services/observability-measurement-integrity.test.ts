import { describe, expect, it, vi } from 'vitest';
import { loadavg } from 'node:os';
import { ObservabilityService } from '@/services/observability.service';

describe('observability measurement integrity', () => {
  it('reports measured host load and process CPU seconds, not constant zeroes', () => {
    const spy = vi.spyOn(process, 'cpuUsage').mockReturnValue({ user: 1_250_000, system: 250_000 });
    try {
      const before = loadavg();
      const snapshot = ObservabilityService.getSystemSnapshot();
      const after = loadavg();
      expect(snapshot.cpu.usageSeconds).toEqual({ user: 1.25, system: 0.25 });
      expect(snapshot.cpu.loadAvg).toHaveLength(3);
      for (const [i, value] of snapshot.cpu.loadAvg.entries()) {
        expect(value).toBeGreaterThanOrEqual(Math.min(before[i], after[i]));
        expect(value).toBeLessThanOrEqual(Math.max(before[i], after[i]));
      }
      expect(snapshot.memory.rssMB).toBeGreaterThan(0);
    } finally { spy.mockRestore(); }
  });
  it('distinguishes unavailable measurements from measured zero', () => {
    expect(ObservabilityService.getSystemSnapshot()).toMatchObject({ eventLoop: { lagMs: null }, activeConnections: null, pendingRequests: null, queueSize: null });
  });
  it('rejects invalid metrics and retains measured zero in dashboard aggregation', async () => {
    ObservabilityService.recordMetric('measurement-fixture', 8);
    ObservabilityService.recordMetric('measurement-fixture', Number.NaN);
    ObservabilityService.recordMetric('measurement-fixture', Infinity);
    ObservabilityService.recordMetric('measurement-fixture', 0);
    expect(ObservabilityService.getMetrics('measurement-fixture').map(x => x.value)).toEqual([8, 0]);
    expect((await ObservabilityService.getDashboard()).topMetrics).toContainEqual({name:'measurement-fixture',latest:0,avg:4,count:2});
  });
});
