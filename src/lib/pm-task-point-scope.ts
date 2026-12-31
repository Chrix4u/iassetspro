import type { MachineChecklistGroup, MachineChecklistPoint } from '@/lib/pm-machine-checklist';

export interface InspectionTaskPointLink {
  pmTaskId: string;
  inspectionPointId: string;
}

/** Determine shared registered parts across both operating states, without exposing
 * the other state's task details to the selected checklist.
 */
export function partsWithMultipleInspectionTasks(
  assignments: readonly { componentId: string | null; pmTaskId: string }[],
): Set<string> {
  const taskIdsByPart = new Map<string, Set<string>>();
  for (const { componentId, pmTaskId } of assignments) {
    if (!componentId || !pmTaskId) continue;
    const ids = taskIdsByPart.get(componentId) ?? new Set<string>();
    ids.add(pmTaskId);
    taskIdsByPart.set(componentId, ids);
  }
  return new Set([...taskIdsByPart].filter(([, ids]) => ids.size > 1).map(([id]) => id));
}

/** Legacy fallback is allowed only for a single task on a completely
 * unmapped part. An explicit link to any other task (including another operating
 * state or a historical task) is evidence that inference is unsafe. */
export function inspectionPointsForTask(
  group: MachineChecklistGroup,
  pmTaskId: string,
  links: readonly InspectionTaskPointLink[],
): { points: MachineChecklistPoint[]; mappingRequired: boolean; explicit: boolean } {
  const assignedIds = new Set(group.tasks.map((task) => task.pmTask.id));
  if (!assignedIds.has(pmTaskId)) return { points: [], mappingRequired: false, explicit: false };
  const ownIds = new Set(group.points.map((point) => point.id));
  const mapped = new Set(links
    .filter((link) => link.pmTaskId === pmTaskId && ownIds.has(link.inspectionPointId))
    .map((link) => link.inspectionPointId));
  if (mapped.size) {
    return { points: group.points.filter((point) => mapped.has(point.id)), mappingRequired: false, explicit: true };
  }
  const hasExplicitLink = links.some(link => ownIds.has(link.inspectionPointId));
  if (group.points.length && (assignedIds.size > 1 || group.requiresExplicitTaskMapping || hasExplicitLink)) {
    return { points: [], mappingRequired: true, explicit: false };
  }
  return { points: group.points, mappingRequired: false, explicit: false };
}

/** Unique recordable scope for the selected state's tasks, independent of the
 * UI layout. Keep the original group for mapping diagnostics/administration. */
export function inspectionPointsForPart(
  group: MachineChecklistGroup,
  links: readonly InspectionTaskPointLink[],
): { points: MachineChecklistPoint[]; mappingRequired: boolean } {
  const tasks = [...new Set(group.tasks.map(task => task.pmTask.id))];
  const perTask = tasks.map(taskId => inspectionPointsForTask(group, taskId, links));
  const allowed = new Set(perTask.flatMap(result => result.points.map(point => point.id)));
  return {
    points: group.points.filter(point => allowed.has(point.id)),
    mappingRequired: perTask.some(result => result.mappingRequired),
  };
}

/** A physical checkpoint is exported once, with only the PM tasks actually
 * authorized for that checkpoint. Never label a measured value with every
 * task on its part when the stored associations are more specific.
 */
export function inspectionTaskLabelsForPoint(
  group: MachineChecklistGroup,
  pointId: string,
  links: readonly InspectionTaskPointLink[],
): string[] {
  if (!group.points.some((point) => point.id === pointId)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const assignment of group.tasks) {
    const task = assignment.pmTask;
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    if (inspectionPointsForTask(group, task.id, links).points.some((point) => point.id === pointId)) {
      result.push(`#${task.taskNumber} ${task.description}`);
    }
  }
  return result;
}

export function missingInspectionTaskMappings(
  groups: readonly MachineChecklistGroup[],
  links: readonly InspectionTaskPointLink[],
): { partCount: number; taskCount: number; firstComponentId: string | null } {
  let partCount = 0;
  let taskCount = 0;
  let firstComponentId: string | null = null;
  for (const group of groups) {
    if (!group.points.length) continue;
    const ids = [...new Set(group.tasks.map((task) => task.pmTask.id))];
    const missing = ids.filter((id) => inspectionPointsForTask(group, id, links).mappingRequired).length;
    if (missing) {
      partCount += 1;
      taskCount += missing;
      firstComponentId ??= group.component.id;
    }
  }
  return { partCount, taskCount, firstComponentId };
}

/** Canonical issued-paper scope, derived only from active assignments and configured points. */
export function plannedPaperInspectionScope<
  T extends { componentId: string | null; pmTaskId: string },
  P extends { id: string; componentId: string },
>(
  assignments: readonly T[],
  points: readonly P[],
  links: readonly InspectionTaskPointLink[],
  sharedPartIds: ReadonlySet<string> = new Set<string>(),
): { pointIds: string[]; pairs: InspectionTaskPointLink[]; missingTaskMappings: number } {
  const tasksByPart = new Map<string, Set<string>>();
  for (const assignment of assignments) {
    if (!assignment.componentId) continue;
    if (!tasksByPart.has(assignment.componentId)) tasksByPart.set(assignment.componentId, new Set());
    tasksByPart.get(assignment.componentId)!.add(assignment.pmTaskId);
  }
  const pointsByPart = new Map<string, P[]>();
  for (const point of points) {
    if (!pointsByPart.has(point.componentId)) pointsByPart.set(point.componentId, []);
    pointsByPart.get(point.componentId)!.push(point);
  }
  const pairs: InspectionTaskPointLink[] = [];
  let missingTaskMappings = 0;
  for (const [componentId, taskIds] of tasksByPart) {
    const partPoints = pointsByPart.get(componentId) || [];
    const pointSet = new Set(partPoints.map((point) => point.id));
    const hasExplicitLink = links.some(link => pointSet.has(link.inspectionPointId));
    for (const pmTaskId of taskIds) {
      const explicitlySelected = new Set(links.filter((link) =>
        link.pmTaskId === pmTaskId && pointSet.has(link.inspectionPointId)).map((link) => link.inspectionPointId));
      if (partPoints.length && !explicitlySelected.size && (taskIds.size > 1 || sharedPartIds.has(componentId) || hasExplicitLink)) {
        missingTaskMappings += 1;
        continue;
      }
      const chosen = explicitlySelected.size ? partPoints.filter((point) => explicitlySelected.has(point.id)) : partPoints;
      for (const point of chosen) pairs.push({ pmTaskId, inspectionPointId: point.id });
    }
  }
  return { pointIds: [...new Set(pairs.map((pair) => pair.inspectionPointId))], pairs, missingTaskMappings };
}
