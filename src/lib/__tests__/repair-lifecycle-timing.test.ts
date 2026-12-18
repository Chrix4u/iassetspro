import { describe,it,expect } from 'vitest';
import { calculateRepairLifecycle, firstPlannerAssignment, minutesBetween } from '../repair-lifecycle-timing';
const d=(h:number,m=0)=>new Date(Date.UTC(2025,2,3,h,m));
const timer=(h:number,m:number,eh:number,em:number,reason:string|null,userId='tech')=>({userId,action:'start',startTime:d(h,m),endTime:d(eh,em),timestamp:d(h,m),loggedById:null,pauseReason:reason,duration:(d(eh,em).getTime()-d(h,m).getTime())/3600000,breakMinutes:0});
describe('repair lifecycle timing',()=>{
  const base={
    requestedAt:d(7,5),approvedAt:d(7,10),plannerAssignedAt:d(7,12),createdAt:d(7,15),
    initiallyAssignedAt:d(7,20),actualStart:d(7,30),actualEnd:d(10,10),status:'closed',
    history:[{toStatus:'assigned',createdAt:d(7,20)},{toStatus:'in_progress',createdAt:d(7,30)},{toStatus:'waiting_parts',createdAt:d(8)},{toStatus:'in_progress',createdAt:d(8,20)},{toStatus:'completed',createdAt:d(10,10)},{toStatus:'verified',createdAt:d(10,20)},{toStatus:'closed',createdAt:d(10,30)}],
    timers:[timer(7,30,8,0,'waiting_parts'),timer(8,20,9,0,'break'),timer(9,15,10,0,null)],
    outages:[{occurredAt:d(7),restoredAt:d(10),isPlanned:false,operationalRepair:false,status:'closed'}],
    downtime:[],materialRequests:[{createdAt:d(8),issuedAt:d(8,20)}],toolRequests:[],skillRequests:[],
  };
  it('uses the actual lifecycle events and separates labor, waiting and physical outage',()=>{
    const r=calculateRepairLifecycle(base,d(11));
    expect(r).toMatchObject({reportingDelayMinutes:5,approvalMinutes:5,plannerAssignmentMinutes:2,conversionMinutes:5,assignmentMinutes:5,assignmentToStartMinutes:10,responseMinutes:25,materialWaitingMinutes:20,breakMinutes:15,activeRepairMinutes:115,laborMinutes:115,engineeringDowntimeMinutes:180,restorationToCompletionMinutes:10,verificationMinutes:10,closureMinutes:10,turnaroundMinutes:205,downtimeProvisional:false});
    expect(r.materialRequestLead).toEqual({minutes:20,samples:1});
  });
  it('does not double count simultaneous staff effort or overlapping physical outages',()=>{
    const r=calculateRepairLifecycle({...base,timers:[...base.timers,timer(8,30,8,50,null,'assistant')],downtime:[{downtimeStart:d(7,15),downtimeEnd:d(9,15),category:'unplanned'}]},d(11));
    expect(r.activeRepairMinutes).toBe(115);
    expect(r.laborMinutes).toBe(135);
    expect(r.engineeringDowntimeMinutes).toBe(180);
  });
  it('never substitutes closure for restoration or absent milestones',()=>{
    const r=calculateRepairLifecycle({...base,approvedAt:null,plannerAssignedAt:null,outages:[],downtime:[]},d(11));
    expect(r.approvalMinutes).toBeNull();expect(r.engineeringDowntimeMinutes).toBeNull();expect(r.timestamps.restored).toBeNull();
    const open=calculateRepairLifecycle({...base,outages:[{...base.outages[0],restoredAt:null}]},d(11));
    expect(open.downtimeProvisional).toBe(true);expect(open.engineeringDowntimeMinutes).toBe(240);expect(open.timestamps.restored).toBeNull();
  });
  it('keeps invalid or reversed timing unknown',()=>{
    expect(minutesBetween(d(9),d(8))).toBeNull();
    expect(firstPlannerAssignment([{createdAt:d(9),newValues:'{}'},{createdAt:d(8),newValues:'{"workflowStatus":"assigned_to_planner","assignedPlannerId":"p"}'}])).toEqual(d(8));
  });
});
