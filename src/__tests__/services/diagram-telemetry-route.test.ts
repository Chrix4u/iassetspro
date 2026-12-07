import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({session:vi.fn(),permission:vi.fn(),admin:vi.fn(),scope:vi.fn(),modules:vi.fn(),overlay:vi.fn()}));
vi.mock('@/lib/auth',()=>({getSession:m.session,hasPermission:m.permission,isAdmin:m.admin}));
vi.mock('@/lib/plant-scope',()=>({getPlantScope:m.scope}));
vi.mock('@/lib/module-access.server',()=>({getUnavailableOperationalModules:m.modules}));
vi.mock('@/services/diagramTelemetry.service',()=>({DiagramTelemetryService:{readOverlay:m.overlay}}));
import {GET} from '@/app/api/telemetry/overlay/route';
const request=()=>new NextRequest('http://localhost/api/telemetry/overlay?diagramId=d1');
beforeEach(()=>{vi.resetAllMocks();m.session.mockReturnValue({userId:'u1',roles:[]});m.admin.mockReturnValue(false);m.permission.mockReturnValue(true);m.scope.mockResolvedValue({plantId:'p1',isScoped:true,isSystemWide:false,accessiblePlantIds:['p1']});m.modules.mockResolvedValue([]);m.overlay.mockResolvedValue({snapshots:[],alarms:[]});});
describe('overlay API authorization',()=>{
 it('denies unauthenticated and missing-permission requests before reading data',async()=>{m.session.mockReturnValueOnce(null);expect((await GET(request())).status).toBe(401);m.permission.mockImplementation((_s,p)=>p==='digital_twin.view');expect((await GET(request())).status).toBe(403);expect(m.overlay).not.toHaveBeenCalled();});
 it('denies an invalid selected plant and either unavailable module',async()=>{m.scope.mockResolvedValueOnce({denyAccess:true});expect((await GET(request())).status).toBe(403);m.modules.mockResolvedValueOnce(['digital_twin']).mockResolvedValueOnce(['iot_sensors']);expect((await GET(request())).status).toBe(403);expect((await GET(request())).status).toBe(403);expect(m.modules).toHaveBeenCalledWith(['digital_twin','iot_sensors']);expect(m.overlay).not.toHaveBeenCalled();});
 it('passes server-derived scope and does not cache successful responses',async()=>{const response=await GET(request());expect(response.status).toBe(200);expect(response.headers.get('Cache-Control')).toBe('no-store');expect(m.overlay).toHaveBeenCalledWith('d1',expect.objectContaining({plantId:'p1'}));});
 it('does not distinguish foreign or missing diagrams and masks internal errors',async()=>{m.overlay.mockResolvedValueOnce(null);expect((await GET(request())).status).toBe(404);m.overlay.mockRejectedValueOnce(new Error('private connection detail'));const response=await GET(request());expect(response.status).toBe(500);expect(await response.json()).toEqual({success:false,error:'Telemetry overlay unavailable'});});
});
