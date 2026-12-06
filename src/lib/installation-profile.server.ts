import { db } from '@/lib/db';
import { REPAIRS_PILOT_WORK_ORDER_TYPES } from '@/lib/installation-profile';
// Refuse mixed historical databases; a pilot must be a separately provisioned
// company database. No records are deleted, reclassified, or migrated here.
export async function assertRepairsPilotDatabaseReady(){
 const [schedules,assignments,otherOrders]=await Promise.all([
  db.pmSchedule.count(),db.pmScheduleTask.count(),db.workOrder.count({where:{OR:[{type:{notIn:[...REPAIRS_PILOT_WORK_ORDER_TYPES]}},{pmScheduleId:{not:null}}]}}),
 ]);
 if(schedules||assignments||otherOrders)throw new Error('Repairs pilot requires a dedicated database without PM schedules, assignments, or non-repair work orders');
}
