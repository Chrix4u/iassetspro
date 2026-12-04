import { actionListLimitJson, type ActionListParameter } from '@/lib/pm-action-list-parameters';

export type ActionListPreviewCheckpoint = {
  id: string;
  parameterKey: string | null;
  name: string;
  inspectionType: string;
  normalRange: string | null;
  recordCount: number;
  linkedTaskIds: string[];
};

export type ActionListPreviewPart = {
  id: string;
  componentCode: string;
  name: string;
  hierarchyPath: Array<{ id: string; componentCode: string; name: string }>;
  hierarchyComplete: boolean;
  parameters: ActionListPreviewCheckpoint[];
};

export type ActionListPreviewItem = {
  componentId: string;
  componentCode: string;
  componentName: string;
  hierarchyPath: string;
  hierarchyComplete: boolean;
  parameterKey: string;
  parameterName: string;
  checkpointId: string | null;
  action: 'create' | 'reuse' | 'revise' | 'conflict';
  mapping: 'already-linked' | 'will-link' | 'not-applicable';
  reason: string | null;
};

/** Build a no-write preview from the server-sourced checkpoint/evidence snapshot. */
export function buildActionListAssignmentPreview(input: {
  parts: readonly ActionListPreviewPart[];
  parameters: readonly ActionListParameter[];
  pmTaskId: string;
  reviseUnused: boolean;
}): ActionListPreviewItem[] {
  return input.parts.flatMap((part) => input.parameters.map((parameter) => {
    const existing = part.parameters.find((point) =>
      (point.parameterKey || point.name).trim().toLowerCase() === parameter.key.trim().toLowerCase());
    const base = {
      componentId: part.id,
      componentCode: part.componentCode,
      componentName: part.name,
      hierarchyPath: part.hierarchyPath.map(node => node.componentCode + ' · ' + node.name).join(' / '),
      hierarchyComplete: part.hierarchyComplete,
      parameterKey: parameter.key,
      parameterName: parameter.name,
      checkpointId: existing?.id ?? null,
    };
    if (!part.hierarchyComplete) return {
      ...base, action: 'conflict' as const, mapping: existing?.linkedTaskIds.includes(input.pmTaskId)
        ? 'already-linked' as const : existing ? 'will-link' as const : 'not-applicable' as const,
      reason: 'Parent hierarchy is incomplete or inconsistent; correct the registered part hierarchy first.',
    };
    if (!existing) return {
      ...base, action: 'create' as const, mapping: 'not-applicable' as const, reason: null,
    };
    const mapping = existing.linkedTaskIds.includes(input.pmTaskId) ? 'already-linked' as const : 'will-link' as const;
    if (existing.inspectionType !== parameter.method) return {
      ...base, action: 'conflict' as const, mapping, reason: 'Inspection method differs; an existing checkpoint cannot be converted in place.',
    };
    const requestedRange = actionListLimitJson(parameter);
    if (existing.normalRange === requestedRange) return {
      ...base, action: 'reuse' as const, mapping, reason: null,
    };
    if (input.reviseUnused && existing.recordCount === 0) return {
      ...base, action: 'revise' as const, mapping, reason: 'Explicit revision is permitted because no inspection readings are saved.',
    };
    return {
      ...base, action: 'conflict' as const, mapping,
      reason: existing.recordCount > 0
        ? 'Existing limits are protected because inspection readings already exist.'
        : 'Existing limits differ; enable reviewed revision for an unused checkpoint.',
    };
  }));
}
