import {describe,it,expect,vi,beforeEach} from 'vitest';
const counts=vi.hoisted(()=>({schedules:vi.fn(),assignments:vi.fn(),orders:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{pmSchedule:{count:counts.schedules},pmScheduleTask:{count:counts.assignments},workOrder:{count:counts.orders}}}));
import {assertRepairsPilotDatabaseReady} from '@/lib/installation-profile.server';
describe('pilot database startup safeguard',()=>{
 beforeEach(()=>{for(const fn of Object.values(counts))fn.mockReset().mockResolvedValue(0);});
 it('allows dedicated repair-only data and checks the complete historical set',async()=>{
  await expect(assertRepairsPilotDatabaseReady()).resolves.toBeUndefined();
  expect(counts.orders).toHaveBeenCalledWith({where:{OR:[{type:{notIn:['corrective','breakdown','emergency']}},{pmScheduleId:{not:null}}]}});
 });
 for(const kind of ['schedules','assignments','orders'] as const)it('refuses a mixed database containing '+kind,async()=>{
  counts[kind].mockResolvedValue(1);await expect(assertRepairsPilotDatabaseReady()).rejects.toThrow(/dedicated database/);
 });
 it('fails closed on database errors',async()=>{counts.schedules.mockRejectedValue(new Error('database unavailable'));await expect(assertRepairsPilotDatabaseReady()).rejects.toThrow('database unavailable');});
});
