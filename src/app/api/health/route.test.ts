// @vitest-environment node
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({query:vi.fn(),redis:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{$queryRaw:mocks.query}}));
vi.mock('@/lib/redis-health',()=>({readRedisHealth:mocks.redis}));
import {GET} from '@/app/api/health/route';

describe('health readiness endpoint',()=>{
 beforeEach(()=>{mocks.query.mockReset().mockResolvedValue([{one:1}]);mocks.redis.mockReset().mockResolvedValue({status:'healthy',latencyMs:1});vi.stubEnv('REDIS_URL','redis://fixture.example.test:6379');vi.stubEnv('IASSETSPRO_INSTALLATION_ID','fixture');});
 afterEach(()=>vi.unstubAllEnvs());
 it('reports memory cache and Redis separately',async()=>{const r=await GET();expect(r.status).toBe(200);expect(await r.json()).toMatchObject({status:'healthy',checks:{database:{status:'healthy'},cache:{status:'healthy'},redis:{status:'healthy'}}});expect(mocks.redis).toHaveBeenCalledWith('redis://fixture.example.test:6379',true);expect(r.headers.get('cache-control')).toBe('no-store');});
 it('returns unavailable on a configured Redis failure despite healthy memory cache',async()=>{mocks.redis.mockResolvedValue({status:'degraded',latencyMs:1});const r=await GET();expect(r.status).toBe(503);expect(await r.json()).toMatchObject({status:'degraded',checks:{cache:{status:'healthy'},redis:{status:'degraded'}}});});
 it('does not expose private database exception contents',async()=>{mocks.query.mockRejectedValueOnce(Error('fixture private database error'));const r=await GET();expect(r.status).toBe(503);const body=await r.text();expect(body).toContain('Database check failed');expect(body).not.toContain('fixture private database error');});
 it('labels legacy memory-only mode as not configured rather than healthy Redis',async()=>{vi.stubEnv('IASSETSPRO_INSTALLATION_ID','');vi.stubEnv('REDIS_URL','');mocks.redis.mockResolvedValue({status:'not_configured',latencyMs:0});const r=await GET();expect(r.status).toBe(200);expect(await r.json()).toMatchObject({checks:{redis:{status:'not_configured'}}});expect(mocks.redis).toHaveBeenCalledWith('',false);});
});
