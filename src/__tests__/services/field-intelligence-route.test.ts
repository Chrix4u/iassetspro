import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({session:vi.fn(),permission:vi.fn(),admin:vi.fn(),plant:vi.fn(),modules:vi.fn(),teams:vi.fn(),assets:vi.fn(),counts:vi.fn()}));
vi.mock('@/lib/auth',()=>({getSession:m.session,hasPermission:m.permission,isAdmin:m.admin}));
vi.mock('@/lib/db',()=>({db:{asset:{findMany:m.assets},workOrder:{groupBy:m.counts},workOrderTeamMember:{findMany:m.teams}}}));
vi.mock('@/lib/module-access.server',()=>({getUnavailableOperationalModules:m.modules}));
vi.mock('@/lib/plant-scope',async original=>({...await original<typeof import('@/lib/plant-scope')>(),getPlantScope:m.plant}));
import {GET} from '@/app/api/field/nearby/route';
import {POST} from '@/app/api/field/route/optimize/route';
const nearby=(q='lat=0&lon=0')=>new NextRequest(`http://localhost/api/field/nearby?${q}`);
const optimize=(body:unknown)=>new NextRequest('http://localhost/api/field/route/optimize',{method:'POST',body:JSON.stringify(body)});
beforeEach(()=>{vi.resetAllMocks();m.session.mockReturnValue({userId:'u1',roles:[]});m.permission.mockImplementation((_s,p)=>p==='assets.view');m.admin.mockReturnValue(false);m.plant.mockResolvedValue({plantId:'p1',isScoped:true,isSystemWide:false,accessiblePlantIds:['p1']});m.modules.mockResolvedValue([]);m.assets.mockResolvedValue([]);m.counts.mockResolvedValue([]);m.teams.mockResolvedValue([]);});
describe('field API authorization',()=>{
 it('denies unauthenticated or disabled asset access',async()=>{m.session.mockReturnValueOnce(null);expect((await GET(nearby())).status).toBe(401);m.permission.mockReturnValueOnce(false);expect((await GET(nearby())).status).toBe(403);m.modules.mockResolvedValueOnce(['assets']);expect((await POST(optimize({startLat:0,startLon:0,assetIds:['a']}))).status).toBe(403);expect(m.assets).not.toHaveBeenCalled();});
 it('applies selected plant and omits work order counts without permission',async()=>{const response=await GET(nearby());expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');expect(m.assets).toHaveBeenCalledWith(expect.objectContaining({where:{AND:[{plantId:'p1'},{location:{not:null}}]}}));expect(m.counts).not.toHaveBeenCalled();});
 it('validates zero, missing coordinates and route IDs; hides foreign assets',async()=>{expect((await GET(nearby('lon=0'))).status).toBe(400);expect((await POST(optimize({startLat:0,startLon:0,assetIds:['a','a']}))).status).toBe(400);expect((await POST(optimize({startLat:0,startLon:0,assetIds:['foreign']}))).status).toBe(404);expect(m.assets).toHaveBeenCalledWith(expect.objectContaining({where:{AND:[{plantId:'p1'},{id:{in:['foreign']}}]}}));});
 it('denies unauthorized selected plants before data access',async()=>{m.plant.mockResolvedValueOnce({denyAccess:true});expect((await GET(nearby())).status).toBe(403);expect(m.assets).not.toHaveBeenCalled();});
});
