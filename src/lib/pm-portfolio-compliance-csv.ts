import { csvCell } from '@/lib/csv';
import type { PmPortfolioComplianceResult } from '@/services/pm/pmPortfolioCompliance.service';

/** Complete evidence register, never the top-ten preview. One row per deduplicated generated PM cycle. */
export function buildPmPortfolioComplianceCsv(data: PmPortfolioComplianceResult, plantId: string, departmentId?: string): string {
  const cycles = data.cycles;
  if (!cycles || cycles.length !== data.summary.maturedCycles
    || new Set(cycles.map(cycle => cycle.identity)).size !== cycles.length) {
    throw new Error('Complete compliance evidence was not available');
  }
  const headers = ['Row type', 'Plant ID', 'Department filter ID', 'Window start UTC', 'Window end UTC', 'Window days',
    'Matured generated cycles', 'Completed task cycles', 'Open overdue cycles', 'Missed cycles', 'Completion percent',
    'Department ID', 'Department', 'Asset ID', 'Machine code', 'Machine name', 'Cycle ID', 'PM task ID',
    'Task number', 'Task description', 'PM type', 'Maintenance mode', 'Due at UTC', 'Task cycle outcome',
    'Task completed at UTC', 'Delay minutes', 'Work order ID', 'Work order number', 'Work order status'];
  const context = [plantId, departmentId || '', data.window.start, data.window.end, data.window.days];
  const summary = ['Summary', ...context, data.summary.maturedCycles, data.summary.completed,
    data.summary.openOverdue, data.summary.missed, data.summary.completionCompliancePct, ...Array(18).fill('')];
  const rows = cycles.map(cycle => ['Cycle', ...context, '', '', '', '', '', cycle.departmentId,
    cycle.departmentName, cycle.assetId, cycle.assetTag, cycle.assetName, cycle.identity, cycle.pmScheduleTaskId,
    cycle.taskNumber, cycle.description, cycle.pmType, cycle.maintenanceMode, cycle.dueAt, cycle.outcome,
    cycle.completedAt, cycle.delayMinutes, cycle.workOrderId, cycle.workOrderNumber, cycle.workOrderStatus]);
  return '\ufeff' + [headers, summary, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
