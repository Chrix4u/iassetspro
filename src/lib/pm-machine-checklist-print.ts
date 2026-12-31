import { parseInspectionLimits } from '@/lib/pm-inspection';
import { actionListAcceptance } from '@/lib/pm-action-list-parameters';
import { inspectionPointsForPart, inspectionTaskLabelsForPoint } from '@/lib/pm-task-point-scope';
import type { MachineChecklistGroup, MachineChecklistTask } from '@/lib/pm-machine-checklist';

export interface PrintableMachineInspectionData {
  explicitTaskPointLinks?: import('@/lib/pm-task-point-scope').InspectionTaskPointLink[];
  machine: {
    id: string; name: string; assetTag: string; plantId: string;
    description?: string | null; location?: string | null;
  };
  equipmentState: 'running' | 'standstill';
  generatedAt: string;
  totalAssignments: number;
  totalConfiguredPoints: number;
  unconfiguredTasks: number;
  groups: MachineChecklistGroup[];
  generalTasks: MachineChecklistTask[];
}

export interface PrintableMachineInspectionRow {
  id: string;
  partCode: string;
  partName: string;
  assignedTasks: string;
  checkName: string;
  method: string;
  reference: string;
  actual: string;
  outcome: string;
  remarks: string;
  recordedAt: string;
  recordedState: 'running' | 'standstill' | 'unknown';
  captureSource?: 'paper' | 'digital' | 'unknown';
  fieldInspectedAt?: string;
  fieldInspectorName?: string;
  paperReference?: string;
  correctiveWorkOrder: string;
  requiresConfiguration: boolean;
}

function taskText(task: MachineChecklistTask): string {
  return `#${task.pmTask.taskNumber} ${task.pmTask.description}`;
}

function formatDateTime(dateValue: string | Date | null): string {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

/**
 * A printable snapshot of the latest SAVED records. Never present unsaved
 * form inputs, an unknown parameter range, or a blank check as a passing result.
 * Values from different rows may have different inspection timestamps.
 */
export function buildMachineInspectionPrintRows(
  data: PrintableMachineInspectionData,
): PrintableMachineInspectionRow[] {
  const rows: PrintableMachineInspectionRow[] = [];
  for (const group of data.groups) {
    const assignedTasks = group.tasks.map(taskText).join('; ');
    const links = data.explicitTaskPointLinks || [];
    const scoped = inspectionPointsForPart(group, links);
    if (scoped.mappingRequired || scoped.points.length === 0) {
      rows.push({
        id: `unconfigured-${group.component.id}`,
        partCode: group.component.componentCode,
        partName: group.component.name,
        assignedTasks,
        checkName: scoped.mappingRequired ? 'Exact task/check mapping required' : 'Inspection point not configured',
        method: '—',
        reference: 'Requires planner setup',
        actual: '', outcome: 'UNCONFIGURED', remarks: '', recordedAt: '',
        recordedState: 'unknown', correctiveWorkOrder: '', requiresConfiguration: true,
      });
    }

    for (const point of scoped.points) {
      const limits = parseInspectionLimits(point.normalRange);
      const reference = point.inspectionType === 'measurement'
        ? (limits.min === null && limits.max === null
          ? 'Numeric limits NOT SET'
          : `${limits.min === null ? 'MAX ' + limits.max
            : limits.max === null ? 'MIN ' + limits.min
              : limits.min + ' – ' + limits.max} ${limits.unit || ''}`.trim())
        : point.inspectionType === 'visual'
          ? actionListAcceptance(point.normalRange) || 'Sight / qualitative observation'
          : 'Legacy method — reconfigure';
      const record = point.latestRecord;
      const actual = !record ? '' : record.result === 'not_measured'
        ? 'N/A — not measurable' :
        point.inspectionType === 'measurement'
          ? `${record.value ?? ''}${record.value !== null && record.value !== '' && limits.unit ? ` ${limits.unit}` : ''}`
          : (record.findings || record.value || '');
      rows.push({
        id: point.id,
        partCode: group.component.componentCode,
        partName: group.component.name,
        assignedTasks: inspectionTaskLabelsForPoint(group, point.id, links).join('; '),
        checkName: point.name,
        method: point.inspectionType,
        reference,
        actual,
        outcome: record?.result.toUpperCase().replace(/_/g, ' ') || 'NOT RECORDED',
        remarks: record?.findings || '',
        recordedAt: record ? formatDateTime(record.inspectedAt) : '',
        recordedState: record?.equipmentState === 'running' || record?.equipmentState === 'standstill'
          ? record.equipmentState : 'unknown',
        captureSource: record?.captureSource === 'paper' ? 'paper'
          : record?.captureSource === 'digital' ? 'digital' : 'unknown',
        fieldInspectedAt: record?.fieldInspectedAt ? formatDateTime(record.fieldInspectedAt) : '',
        fieldInspectorName: record?.fieldInspectorName || '',
        paperReference: record?.paperReference || '',
        correctiveWorkOrder: point.openCorrectiveWorkOrder
          ? `${point.openCorrectiveWorkOrder.woNumber} (${point.openCorrectiveWorkOrder.status})`
          : '',
        requiresConfiguration: point.inspectionType !== 'visual' && point.inspectionType !== 'measurement',
      });
    }
  }

  for (const task of data.generalTasks) {
    rows.push({
      id: `general-${task.id}`,
      partCode: 'UNASSIGNED',
      partName: 'Machine-wide task',
      assignedTasks: taskText(task),
      checkName: 'Assign to exact part and configure inspection point',
      method: '—',
      reference: 'Requires planner setup',
      actual: '', outcome: 'UNCONFIGURED', remarks: '', recordedAt: '',
      recordedState: 'unknown', correctiveWorkOrder: '', requiresConfiguration: true,
    });
  }
  return rows;
}

export function machineInspectionPrintSummary(rows: PrintableMachineInspectionRow[]) {
  const recorded = rows.filter(row =>
    row.outcome !== 'NOT RECORDED' && !row.requiresConfiguration);
  return {
    checks: rows.filter(row => !row.requiresConfiguration).length,
    recorded: recorded.length,
    normal: recorded.filter(row => row.outcome === 'PASS').length,
    abnormal: recorded.filter(row => row.outcome !== 'PASS' && row.outcome !== 'NOT MEASURED').length,
    notMeasured: recorded.filter(row => row.outcome === 'NOT MEASURED').length,
    unconfigured: rows.filter(row => row.requiresConfiguration).length,
  };
}

