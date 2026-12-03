import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({session:vi.fn(),admin:vi.fn(),scope:vi.fn(),can:vi.fn(),path:vi.fn(),entity:vi.fn()}));
vi.mock('@/lib/auth',()=>({getSession:m.session,isAdmin:m.admin}));
vi.mock('@/lib/plant-scope',()=>({getPlantScope:m.scope,canAccessPlantStrict:m.can}));
vi.mock('@/services/knowledgeGraph.service',()=>({KnowledgeGraphService:{findPath:m.path,getEntityDetails:m.entity}}));
import {GET as pathGET} from '@/app/api/knowledge-graph/path/route';
import {GET as entityGET} from '@/app/api/knowledge-graph/entity/[id]/route';
const path=(suffix='')=>new NextRequest('http://localhost/api/knowledge-graph/path?from=a&to=b'+suffix);
const entity=(suffix='')=>new NextRequest('http://localhost/api/knowledge-graph/entity/a'+suffix);
const params={params:Promise.resolve({id:'a'})};
beforeEach(()=>{
  vi.resetAllMocks();m.session.mockReturnValue({userId:'actor'});m.admin.mockReturnValue(true);
  m.scope.mockResolvedValue({isSystemWide:false,isScoped:true,plantId:'plant-a'});
  m.can.mockImplementation((_scope:unknown,id:string)=>id==='plant-a');
  m.path.mockResolvedValue({nodes:[],edges:[],totalWeight:0});
  m.entity.mockResolvedValue({entity:null,neighbors:[],relationshipCount:0});
});
describe('cross-domain graph API authorization',()=>{
  it('blocks anonymous and ordinary authenticated users before any graph query',async()=>{
    m.session.mockReturnValue(null);
    expect((await pathGET(path())).status).toBe(401);
    expect((await entityGET(entity(),params)).status).toBe(401);
    m.session.mockReturnValue({userId:'actor'});m.admin.mockReturnValue(false);
    expect((await pathGET(path())).status).toBe(403);
    expect((await entityGET(entity(),params)).status).toBe(403);
    expect(m.path).not.toHaveBeenCalled();expect(m.entity).not.toHaveBeenCalled();
  });
  it('inherits the selected plant and rejects conflicting query scope',async()=>{
    expect((await pathGET(path())).status).toBe(200);
    expect((await entityGET(entity(),params)).status).toBe(200);
    expect(m.path).toHaveBeenCalledWith('a','b','plant-a');
    expect(m.entity).toHaveBeenCalledWith('a','plant-a');
    expect((await pathGET(path('&plantId=plant-b'))).status).toBe(403);
    expect((await entityGET(entity('?plantId=plant-b'),params)).status).toBe(403);
    expect(m.path).toHaveBeenCalledTimes(1);expect(m.entity).toHaveBeenCalledTimes(1);
  });
  it('permits only explicit system-wide admin scope to omit plant',async()=>{
    m.scope.mockResolvedValue({isSystemWide:true,isScoped:false,plantId:null});
    expect((await pathGET(path())).status).toBe(200);
    expect(m.path).toHaveBeenCalledWith('a','b',undefined);
    m.scope.mockResolvedValue({isSystemWide:false,isScoped:false,plantId:null});
    expect((await pathGET(path())).status).toBe(403);
  });
});
