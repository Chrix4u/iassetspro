import {beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({
  raw:vi.fn(),asset:vi.fn(),component:vi.fn(),workOrders:vi.fn(),failures:vi.fn(),users:vi.fn(),
  inventory:vi.fn(),sensors:vi.fn(),instructions:vi.fn(),findAsset:vi.fn(),woCount:vi.fn(),failureCount:vi.fn(),
  invalidate:vi.fn(),write:vi.fn(),
}));
vi.mock('@/lib/db',()=>({db:{
  $queryRaw:m.raw,telemetryReading:{create:m.write},asset:{findMany:m.asset,findUnique:m.findAsset},
  componentRegistry:{findMany:m.component},workOrder:{findMany:m.workOrders,count:m.woCount},
  failureRecord:{findMany:m.failures,count:m.failureCount},user:{findMany:m.users},inventoryItem:{findMany:m.inventory},
  telemetryDataSource:{findMany:m.sensors},workInstruction:{findMany:m.instructions},
}}));
vi.mock('@/lib/cache',()=>({cache:{getOrSet:(_key:string,fn:()=>unknown)=>fn(),deleteByPrefix:m.invalidate},CACHE_TTL:{LONG:1,MEDIUM:1}}));
import {TimeSeriesService} from '@/services/timeSeries.service';
import {KnowledgeGraphService} from '@/services/knowledgeGraph.service';
import {PredictiveEngine} from '@/services/predictiveEngine.service';
import {IndustrialKpiService} from '@/services/industrialKpi.service';
beforeEach(()=>{
  vi.resetAllMocks();
  for(const mock of [m.asset,m.component,m.workOrders,m.failures,m.users,m.inventory,m.sensors,m.instructions])mock.mockResolvedValue([]);
  m.woCount.mockResolvedValue(0);m.failureCount.mockResolvedValue(0);
});
describe('supporting industrial services use recorded evidence',()=>{
  it('returns recorded latest telemetry including a legitimate zero and stable bounded query',async()=>{
    const date=new Date('2026-01-01T00:00:00Z');
    m.raw.mockResolvedValue([{sourceId:'source-a',latestTimestamp:date,latestValue:0,count:BigInt(12)}]);
    expect(await TimeSeriesService.listSources(10000)).toEqual([{sourceId:'source-a',latestTimestamp:date.toISOString(),latestValue:0,count:12}]);
    expect(m.raw).toHaveBeenCalledTimes(1);
    const [strings,limit]=m.raw.mock.calls[0];
    expect(String(strings.join(' '))).toContain('GROUP BY "sourceId"');
    expect(String(strings.join(' '))).toContain('LEFT JOIN LATERAL');
    expect(limit).toBe(500);
    await TimeSeriesService.write('source-a',0,date);
    expect(m.invalidate).toHaveBeenCalledWith('ts:sources:');
  });
  it('scopes graph entities and removes references to foreign or unavailable nodes',async()=>{
    m.asset.mockResolvedValue([{id:'a',name:'Machine A',plantId:'plant-a'}]);
    m.component.mockResolvedValue([{id:'part-a',assetId:'a',parentId:'foreign',name:'Bearing',componentCode:'A-1',componentType:'part'}]);
    m.workOrders.mockResolvedValue([{id:'wo',title:'WO',assetId:'a',assignedTo:'foreign',plantId:'plant-a'}]);
    m.sensors.mockResolvedValue([{id:'sensor',name:'Meter',sourceType:'mqtt',status:'connected'}]);
    const g=await KnowledgeGraphService.buildGraph('plant-a');
    expect(m.asset).toHaveBeenCalledWith(expect.objectContaining({where:{plantId:'plant-a'}}));
    expect(m.failures).toHaveBeenCalledWith(expect.objectContaining({where:{component:{assetId:{in:['a']}},OR:[{assetId:null},{assetId:{in:['a']}}]}}));
    expect(m.users).toHaveBeenCalledWith(expect.objectContaining({where:{status:'active',plantAccess:{some:{plantId:'plant-a'}}}}));
    for(const query of [m.inventory,m.sensors])expect(query).toHaveBeenCalledWith(expect.objectContaining({where:{plantId:'plant-a'}}));
    expect(m.instructions).toHaveBeenCalledWith(expect.objectContaining({where:{assetId:{in:['a']},componentId:{in:['part-a']}}}));
    expect(g.nodes).toEqual(expect.arrayContaining([expect.objectContaining({id:'part-a',type:'component'}),expect.objectContaining({id:'sensor',type:'sensor'})]));
    expect(g.edges.some(e=>e.source==='part-a'&&e.target==='a')).toBe(true);
    expect(g.edges.some(e=>e.source==='foreign'||e.target==='foreign')).toBe(false);
    expect(await KnowledgeGraphService.findPath('foreign','foreign','plant-a')).toBeNull();
  });
  it('does not cache a partial graph as successful when telemetry query fails',async()=>{
    m.sensors.mockRejectedValue(new Error('fixture unavailable'));
    await expect(KnowledgeGraphService.buildGraph('plant-a')).rejects.toThrow('fixture unavailable');
  });
  it('uses the recorded failure detection date and excludes unavailable failure history',async()=>{
    m.findAsset.mockResolvedValue({id:'a',condition:'good',criticality:'medium',installedDate:null});
    m.failureCount.mockResolvedValue(3);
    const h=await PredictiveEngine.calculateHealthScore('a');
    expect(m.failureCount).toHaveBeenCalledWith({where:{assetId:'a',detectedAt:{gte:expect.any(Date)}}});
    expect(h.factors).toEqual(expect.arrayContaining([expect.objectContaining({name:'Failure History',description:'3 failures in last year'})]));
    m.failureCount.mockRejectedValue(new Error('fixture unavailable'));
    expect((await PredictiveEngine.calculateHealthScore('a')).factors.some(f=>f.name==='Failure History')).toBe(false);
  });
  it('uses plant-scoped failure counts and oldest actually unassigned backlog date',async()=>{
    await IndustrialKpiService.calculateReliability('plant-a');
    expect(m.failureCount).toHaveBeenCalledWith({where:{detectedAt:{gte:expect.any(Date)},component:{asset:{plantId:'plant-a'}},OR:[{assetId:null},{asset:{plantId:'plant-a'}}]}});
    m.workOrders.mockResolvedValueOnce([
      {id:'assigned',assignedTo:'tech',createdAt:new Date('2026-01-01'),priority:'high',estimatedHours:2,status:'assigned'},
      {id:'unassigned',assignedTo:null,createdAt:new Date('2026-02-01'),priority:'medium',estimatedHours:3,status:'planned'},
    ]).mockResolvedValueOnce([]);
    expect(await IndustrialKpiService.calculateBacklog('plant-a')).toMatchObject({totalOpen:2,oldestUnassigned:'2026-02-01T00:00:00.000Z'});
  });
});
