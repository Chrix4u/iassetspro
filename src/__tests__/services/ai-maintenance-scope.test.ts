import {describe,it,expect,vi,beforeEach} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({session:vi.fn(),scope:vi.fn(),wo:vi.fn(),asset:vi.fn(),chat:vi.fn(),optimize:vi.fn(),override:vi.fn(),view:vi.fn()}));
vi.mock('@/lib/auth',()=>({getSession:m.session,hasPermission:()=>true,isAdmin:()=>false}));
vi.mock('@/lib/plant-scope',()=>({getPlantScope:m.scope,canAccessPlantStrict:(scope:{plantId:string},id:string)=>scope.plantId===id}));
vi.mock('@/services/workOrderAccess.service',()=>({canViewWorkOrder:m.view,hasWorkOrderViewOverride:m.override}));
vi.mock('@/lib/db',()=>({db:{workOrder:{findUnique:m.wo},asset:{findUnique:m.asset}}}));
vi.mock('@/services/ai/maintenanceCopilot.service',()=>({MaintenanceCopilotService:{chat:m.chat}}));
vi.mock('@/services/ai/schedulingOptimizer.service',()=>({SchedulingOptimizerService:{optimizeSchedule:m.optimize}}));
import {POST as chat} from '@/app/api/ai/copilot/route';
import {POST as optimize} from '@/app/api/ai/schedule/optimize/route';
const req=(path:string,body:unknown)=>new NextRequest('http://localhost'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
beforeEach(()=>{vi.resetAllMocks();m.session.mockReturnValue({userId:'actor'});m.scope.mockResolvedValue({plantId:'a'});m.asset.mockResolvedValue({id:'asset',plantId:'a'});m.wo.mockResolvedValue({id:'wo',assetId:'asset',plantId:'a'});m.chat.mockResolvedValue({reply:'fixture'});m.view.mockReturnValue(true);m.override.mockReturnValue(false);m.optimize.mockResolvedValue({summary:{}});});
describe('AI maintenance scope',()=>{
  it('denies foreign assets and inaccessible work orders',async()=>{
    m.asset.mockResolvedValue({id:'asset',plantId:'b'});
    expect((await chat(req('/api/ai/copilot',{message:'pump',sessionId:'s',assetId:'asset'}))).status).toBe(403);
    m.view.mockReturnValue(false);
    expect((await chat(req('/api/ai/copilot',{message:'pump',sessionId:'s',workOrderId:'wo'}))).status).toBe(403);
    expect(m.chat).not.toHaveBeenCalled();
  });
  it('uses server-authorized asset and disables unrestricted historical queries',async()=>{
    expect((await chat(req('/api/ai/copilot',{message:'pump',sessionId:'s',workOrderId:'wo',allowAssetHistory:true}))).status).toBe(200);
    expect(m.chat).toHaveBeenCalledWith(expect.objectContaining({assetId:'asset',plantId:'a',allowAssetHistory:false,technicianId:'actor'}));
    expect((await chat(req('/api/ai/copilot',{message:'pump',sessionId:'s',workOrderId:'wo',assetId:'other'}))).status).toBe(400);
  });
  it('restricts schedule optimization to authorized plant-wide work order viewers',async()=>{
    const body={startDate:'2026-12-01',endDate:'2026-12-05'};
    expect((await optimize(req('/api/ai/schedule/optimize',body))).status).toBe(403);
    m.override.mockReturnValue(true);
    expect((await optimize(req('/api/ai/schedule/optimize',{...body,plantId:'b'}))).status).toBe(403);
    expect((await optimize(req('/api/ai/schedule/optimize',{...body,startDate:'invalid'}))).status).toBe(400);
    expect((await optimize(req('/api/ai/schedule/optimize',body))).status).toBe(200);
    expect(m.optimize).toHaveBeenCalledWith(expect.objectContaining({plantId:'a'}));
  });
});
