import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const queue = vi.hoisted(() => ({ initQueues: vi.fn() }));
const dns = vi.hoisted(() => ({ setDefaultResultOrder: vi.fn(), getDefaultResultOrder: vi.fn(() => 'ipv4first') }));
vi.mock('node:dns', () => dns);
vi.mock('@/lib/queueInit', () => queue);
import { register } from '@/instrumentation';

beforeEach(() => { vi.resetAllMocks(); dns.getDefaultResultOrder.mockReturnValue('ipv4first'); vi.stubEnv('NODE_ENV', 'production'); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('immutable deployment canary queue isolation', () => {
  it('does not consume production jobs while a deployment canary runs', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('IASSETSPRO_DEPLOY_CANARY', '1');
    await register();
    expect(queue.initQueues).not.toHaveBeenCalled();
    expect(dns.setDefaultResultOrder).toHaveBeenCalledExactlyOnceWith('ipv4first');
  });

  it('preserves normal production background processing', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('IASSETSPRO_DEPLOY_CANARY', '0');
    await register();
    expect(queue.initQueues).toHaveBeenCalledOnce();
    expect(dns.setDefaultResultOrder).toHaveBeenCalledExactlyOnceWith('ipv4first');
    expect(dns.setDefaultResultOrder.mock.invocationCallOrder[0]).toBeLessThan(queue.initQueues.mock.invocationCallOrder[0]);
  });

  it('does not alter DNS preference in development or tests', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('IASSETSPRO_DEPLOY_CANARY', '1');
    await register();
    expect(dns.setDefaultResultOrder).not.toHaveBeenCalled();
    expect(queue.initQueues).not.toHaveBeenCalled();
  });

  it('does not import Node-only workers in an Edge runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.stubEnv('IASSETSPRO_DEPLOY_CANARY', '0');
    await register();
    expect(queue.initQueues).not.toHaveBeenCalled();
    expect(dns.setDefaultResultOrder).not.toHaveBeenCalled();
  });
});
