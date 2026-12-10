// @vitest-environment node
import {describe,it,expect,vi} from 'vitest';
import {probeRedis,createRedisHealthReader} from '../redis-health';
const url='redis://fixture:fixture@127.0.0.1:6379';
const fixture=()=>({connect:vi.fn(async()=>{}),ping:vi.fn(async()=>'PONG'),disconnect:vi.fn(),on:vi.fn()});
describe('actual Redis health probe',()=>{
 it('connects, pings and disconnects without mutating data',async()=>{const c=fixture(),make=vi.fn(()=>c);expect(await probeRedis(url,make)).toMatchObject({status:'healthy'});expect(make).toHaveBeenCalledWith(url);expect(c.ping).toHaveBeenCalledOnce();expect(c.disconnect).toHaveBeenCalledOnce();});
 it('fails closed without exposing endpoint or exception details',async()=>{const c=fixture();c.connect.mockRejectedValueOnce(Error('private endpoint and password'));const r=await probeRedis(url,()=>c);expect(r.status).toBe('degraded');expect(JSON.stringify(r)).not.toContain('private');expect(c.disconnect).toHaveBeenCalledOnce();expect((await probeRedis('https://example.test',()=>c)).status).toBe('degraded');});
 it('treats unexpected ping and stuck connection as degraded, releases resources',async()=>{const c=fixture();c.ping.mockResolvedValueOnce('OTHER');expect((await probeRedis(url,()=>c)).status).toBe('degraded');const stuck=fixture();stuck.connect.mockImplementation(()=>new Promise(()=>{}));expect((await probeRedis(url,()=>stuck,20)).status).toBe('degraded');expect(stuck.disconnect).toHaveBeenCalledOnce();});
 it('distinguishes optional memory-only deployment and missing required Redis',async()=>{const probe=vi.fn(async()=>({status:'healthy' as const,latencyMs:1})),read=createRedisHealthReader(probe);expect(await read(undefined,false)).toEqual({status:'not_configured',latencyMs:0});expect(await read(' ',true)).toEqual({status:'degraded',latencyMs:0});expect(probe).not.toHaveBeenCalled();});
 it('coalesces concurrent probes and rechecks after a bounded cooldown',async()=>{let now=0;const probe=vi.fn(async()=>({status:'healthy' as const,latencyMs:1})),read=createRedisHealthReader(probe,()=>now);await Promise.all([read(url,true),read(url,true),read(url,true)]);expect(probe).toHaveBeenCalledTimes(1);now=1001;await read(url,true);expect(probe).toHaveBeenCalledTimes(2);});
});
