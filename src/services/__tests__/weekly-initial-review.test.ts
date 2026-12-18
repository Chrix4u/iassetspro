import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({
  session: vi.fn(), permission: vi.fn(), scope: vi.fn(), find: vi.fn(), write: vi.fn(),
  history: vi.fn(), revision: vi.fn(), outages: vi.fn(), downtime: vi.fn(), transaction: vi.fn(),
  grant: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({getSession: m.session, hasPermission: m.permission}));
vi.mock('@/lib/plant-scope', () => ({ getPlantScope: m.scope, canAccessPlant: vi.fn() }));
vi.mock('@/lib/db', () => ({ db: { weeklyMachineOperatingRecord: {findUnique: m.find}, userPlant: {findFirst: m.grant}, $transaction: m.transaction } }));
vi.mock('@/services/engineeringOutageSource.service', () => ({loadEngineeringOutages: m.outages}));
vi.mock('@/lib/period-analytics', () => ({ computeMachineDowntimeInPeriod: m.downtime }));
import { POST } from '@/app/api/production-records/weekly/review/route';
const record = {id:'r1', plantId:'p1', status:'submitted', submittedById:'planner', availableMinutes:1440, totalStoppageMinutes:480, productionRepairDowntimeMinutes:180, updatedAt:new Date('2026-12-18T08:00:00Z')};
function request(decision='approve', reason?:string) {
  return new NextRequest('http://localhost/api/production-records/weekly/review',{method:'POST', body:JSON.stringify({assetId:'a1',year:2026,week:51,decision,reason})});
}
beforeEach(() => {
  vi.resetAllMocks();
  m.session.mockReturnValue({userId:'reviewer'});
  m.permission.mockReturnValue(true);
  m.scope.mockResolvedValue({isSystemWide:true, plantId:null, accessiblePlantIds:[], accessLevel:null});
  m.find.mockResolvedValue({...record});
  m.write.mockResolvedValue({count:1});
  m.history.mockResolvedValue({_max:{revision:2}});
  m.revision.mockResolvedValue({id:'revision3'});
  m.outages.mockResolvedValue([]);
  m.downtime.mockReturnValue(new Map([['a1',{downtimeMinutes:180,failureCount:3,hasOpenOutage:false}]]));
  m.transaction.mockImplementation(async fn => fn({weeklyMachineOperatingRecord:{updateMany:m.write},weeklyRecordRevision:{aggregate:m.history,create:m.revision}}));
});
describe('initial weekly review', () => {
  it('approves matched submitted record using engineering values with atomic audit', async () => {
    expect((await POST(request())).status).toBe(200);
    expect(m.write).toHaveBeenCalledWith({where:{id:'r1',status:'submitted',updatedAt:record.updatedAt},data:expect.objectContaining({status:'approved',approvedById:'reviewer',engineeringDowntimeMinutes:180,engineeringFailureCount:3,downtimeVarianceMinutes:0})});
    expect(m.revision).toHaveBeenCalledWith({data:expect.objectContaining({revision:3,status:'approved',submittedById:'planner',approvedById:'reviewer'})});
  });
  it('returns a discrepancy with an auditable reason and never changes production numbers', async () => {
    m.downtime.mockReturnValue(new Map([['a1',{downtimeMinutes:240,failureCount:3}]]));
    expect((await POST(request('return','Investigate the 60 minute variance'))).status).toBe(200);
    expect(m.write).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({status:'returned',downtimeVarianceMinutes:-60,approvedById:null})}));
    expect(m.revision).toHaveBeenCalledWith({data:expect.objectContaining({reason:'Investigate the 60 minute variance',status:'rejected'})});
  });
  it('requires permission, separate reviewer and writable plant scope', async () => {
    m.permission.mockReturnValue(false);
    expect((await POST(request())).status).toBe(403);
    m.permission.mockReturnValue(true); m.session.mockReturnValue({userId:'planner'});
    expect((await POST(request())).status).toBe(403);
    m.session.mockReturnValue({userId:'reviewer'});
    m.scope.mockResolvedValue({isSystemWide:false,accessiblePlantIds:[],plantId:null});
    expect((await POST(request())).status).toBe(403);
    m.scope.mockResolvedValue({isSystemWide:false,accessiblePlantIds:['p1'],plantId:null});
    m.grant.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(403);
    expect(m.write).not.toHaveBeenCalled();
  });
  it('refuses mismatches, open outages, already approved records and missing inputs', async () => {
    m.downtime.mockReturnValue(new Map([['a1',{downtimeMinutes:181,failureCount:3}]]));
    expect((await POST(request())).status).toBe(409);
    m.downtime.mockReturnValue(new Map([['a1',{downtimeMinutes:180,failureCount:3,hasOpenOutage:true}]]));
    expect((await POST(request())).status).toBe(409);
    m.find.mockResolvedValue({...record,status:'approved'});
    expect((await POST(request())).status).toBe(409);
    m.find.mockResolvedValue({...record,availableMinutes:null});
    expect((await POST(request())).status).toBe(409);
    expect(m.write).not.toHaveBeenCalled();
  });
  it('does not audit a lost conditional-write race; rejects a missing return reason', async () => {
    m.write.mockResolvedValue({count:0});
    expect((await POST(request())).status).toBe(409);
    expect(m.revision).not.toHaveBeenCalled();
    expect((await POST(request('return',' '))).status).toBe(400);
  });
});
