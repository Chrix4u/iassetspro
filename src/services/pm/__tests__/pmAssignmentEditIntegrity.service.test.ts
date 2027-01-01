import { describe, expect, it, vi } from 'vitest';
import { createPmAssignment, normalizePmAssignmentInput, updatePmAssignment, replacePmAssignmentTarget } from '@/services/pm/pmAssignment.service';

const base = { assetId:'asset-1', componentId:'part-1', pmTaskId:'task-1', pmType:'fbm',
  activityMode:'inspection', inspectionType:'standstill', basis:'meter', value:100, assetMeterId:'meter-1',
  estimatedMinutes:20, leadDays:0 };
const previous = {
  id:'assignment-1', scheduleId:null, assetId:'asset-1', componentId:'part-1', pmTaskId:'task-1',
  basis:'meter', assetMeterId:'meter-1', frequencyInterval:100, frequencyUnit:'hours',
  nextDueReading:1100, updatedAt:new Date('2026-12-30T09:00:00Z'), isActive:true,
};
function harness(meterOverrides: Record<string,unknown> = {}) {
  const tx = {
    asset:{findUnique:vi.fn().mockResolvedValue({id:'asset-1',plantId:'plant-1'})},
    componentRegistry:{findUnique:vi.fn().mockResolvedValue({id:'part-1',assetId:'asset-1',componentType:'part'})},
    pmTask:{findUnique:vi.fn().mockResolvedValue({id:'task-1',plantId:'plant-1',isActive:true})},
    assetMeter:{findUnique:vi.fn().mockResolvedValue({id:'meter-1',assetId:'asset-1',componentId:'part-1',name:'Operating hours',unit:'hours',currentValue:1150,lastReadingAt:new Date('2026-12-31T10:00:00Z'),isActive:true,...meterOverrides})},
    pmScheduleTask:{
      findMany:vi.fn().mockResolvedValue([previous]), findUnique:vi.fn().mockResolvedValue(previous),
      update:vi.fn(async ({where,data}:any)=>({id:where.id,...data})),
      create:vi.fn(async ({data}:any)=>({id:'new',...data})),
    },
    auditLog:{create:vi.fn()},
  };
  return {tx, host:{$transaction:vi.fn(async (callback:any)=>callback(tx))}};
}
describe('direct PM assignment edit integrity',()=>{
  it('retains a saved meter basis even when the maintenance classification is FBM',()=>{
    expect(normalizePmAssignmentInput(base)).toMatchObject({ok:true,value:{basis:'meter',value:100,assetMeterId:'meter-1'}});
  });
  it('retains a calendar basis when classification is UBM and an edit omits frequencyType',()=>{
    expect(normalizePmAssignmentInput({...base,pmType:'ubm',basis:'calendar',value:7,unit:'days',assetMeterId:null,nextDueDate:'2027-01-05'})).toMatchObject({ok:true,value:{basis:'calendar',value:7,unit:'days'}});
  });
  it('keeps explicit event frequency independent of TBM',()=>{
    expect(normalizePmAssignmentInput({...base,pmType:'tbm',basis:null,value:null,assetMeterId:null})).toMatchObject({ok:true,value:{basis:null,value:null}});
  });
  it('rejects unsupported frequency and nonnumeric configuration rather than silently repairing it',()=>{
    expect(normalizePmAssignmentInput({...base,frequencyType:'unknown'}).ok).toBe(false);
    for(const value of [true,[],{},'   '])expect(normalizePmAssignmentInput({...base,value}).ok).toBe(false);
    expect(normalizePmAssignmentInput({...base,estimatedMinutes:true}).ok).toBe(false);
  });
  it('preserves an already-due usage threshold during an unrelated edit and fences against stale closeout',async()=>{
    const {tx}=harness();
    await updatePmAssignment(tx as never,{id:previous.id,plantId:'plant-1',actorId:'planner',input:{...base,frequencyType:'meter',estimatedMinutes:45},previous} as never);
    expect(tx.pmScheduleTask.update).toHaveBeenCalledWith({where:{id:previous.id,updatedAt:previous.updatedAt},data:expect.objectContaining({basis:'meter',estimatedMinutes:45,nextDueReading:1100})});
  });
  it('only recalculates the meter threshold when the explicitly selected interval changes',async()=>{
    const {tx}=harness();
    await updatePmAssignment(tx as never,{id:previous.id,plantId:'plant-1',actorId:'planner',input:{...base,frequencyType:'meter',value:200},previous} as never);
    expect(tx.pmScheduleTask.update).toHaveBeenCalledWith({where:{id:previous.id,updatedAt:previous.updatedAt},data:expect.objectContaining({nextDueReading:1350,frequencyInterval:200})});
  });
  it('keeps the original meter due threshold when a multi-row target save edits metadata',async()=>{
    const {tx,host}=harness();
    await replacePmAssignmentTarget(host as never,{plantId:'plant-1',actorId:'planner',assetId:'asset-1',componentId:'part-1',assignments:[{...base,id:previous.id,frequencyType:'meter',estimatedMinutes:45}]});
    expect(tx.pmScheduleTask.update).toHaveBeenCalledWith({where:{id:previous.id,updatedAt:previous.updatedAt},data:expect.objectContaining({nextDueReading:1100,estimatedMinutes:45})});
  });
  it.each([{currentValue:-1},{currentValue:NaN},{currentValue:1e20},{lastReadingAt:new Date('2099-01-01')}])('rejects an invalid meter baseline %j',async(overrides)=>{
    const {tx}=harness(overrides);
    await expect(createPmAssignment(tx as never,{plantId:'plant-1',actorId:'planner',input:{...base,frequencyType:'meter'}})).rejects.toThrow(/meter/i);
    expect(tx.pmScheduleTask.create).not.toHaveBeenCalled();
  });
});
