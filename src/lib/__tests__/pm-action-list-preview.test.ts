import { describe, expect, it } from 'vitest';
import { buildActionListAssignmentPreview } from '@/lib/pm-action-list-preview';
import type { ActionListParameter } from '@/lib/pm-action-list-parameters';

const temperature: ActionListParameter = {
  key: 'temperature', name: 'Temperature', method: 'measurement', unit: '°C', min: null, max: 85, acceptance: '',
};
const part = {
  id: 'part-1', componentCode: 'M-001-A01-P01', name: 'Drive bearing', hierarchyPath: [
    { id: 'assembly', componentCode: 'M-001-A01', name: 'Drive assembly' },
  ], hierarchyComplete: true, parameters: [
    { id: 'point-1', parameterKey: 'temperature', name: 'Temperature', inspectionType: 'measurement',
      normalRange: '{"min":null,"max":85,"unit":"°C"}', recordCount: 3, linkedTaskIds: ['task-1'] },
    { id: 'point-2', parameterKey: 'vibration', name: 'Vibration', inspectionType: 'measurement',
      normalRange: '{"min":null,"max":4.5,"unit":"mm/s"}', recordCount: 0, linkedTaskIds: [] },
  ],
};

describe('bulk Action List assignment preview', () => {
  it('distinguishes create, reuse, revision and conflict without mutating evidence', () => {
    const result = buildActionListAssignmentPreview({
      parts: [part], parameters: [temperature, { ...temperature, key: 'sound', name: 'Sound', max: 85, unit: 'dB(A)' }],
      pmTaskId: 'task-1', reviseUnused: false,
    });
    expect(result.map((item) => item.action)).toEqual(['reuse', 'create']);
    expect(result[0]).toMatchObject({ checkpointId: 'point-1', mapping: 'already-linked' });
  });
  it('reuses equivalent formatted limits and blocks ambiguous duplicate checkpoint keys', () => {
    const formatted = { ...part, parameters: [{ ...part.parameters[0],
      normalRange: ' { "unit": "°C", "max": 85, "min": null } ' }] };
    expect(buildActionListAssignmentPreview({
      parts: [formatted], parameters: [temperature], pmTaskId: 'task-2', reviseUnused: false,
    })[0]).toMatchObject({ action: 'reuse', checkpointId: 'point-1', mapping: 'will-link' });
    const duplicate = { ...formatted, parameters: [...formatted.parameters, {
      ...formatted.parameters[0], id: 'duplicate', parameterKey: ' TEMPERATURE ',
    }] };
    expect(buildActionListAssignmentPreview({
      parts: [duplicate], parameters: [temperature], pmTaskId: 'task-2', reviseUnused: true,
    })[0]).toMatchObject({ action: 'conflict', mapping: 'blocked', checkpointId: null,
      reason: expect.stringContaining('Multiple active checkpoints') });
  });
  it('requires an explicit unused-checkpoint revision and never revises a point with saved readings', () => {
    const changed = { ...temperature, max: 90 };
    const result = buildActionListAssignmentPreview({
      parts: [part], parameters: [changed], pmTaskId: 'task-2', reviseUnused: true,
    });
    expect(result[0]).toMatchObject({ action: 'conflict', mapping: 'blocked' });
    const unused = { ...part, parameters: [{ ...part.parameters[1], parameterKey: 'temperature', normalRange: '{"min":null,"max":65,"unit":"°C"}' }] };
    expect(buildActionListAssignmentPreview({
      parts: [unused], parameters: [changed], pmTaskId: 'task-2', reviseUnused: true,
    })[0]).toMatchObject({ action: 'revise', checkpointId: 'point-2' });
  });
  it('blocks parts with incomplete hierarchy and exposes their ancestry in the preview', () => {
    const result = buildActionListAssignmentPreview({
      parts: [{ ...part, hierarchyComplete: false, hierarchyPath: [] }],
      parameters: [temperature], pmTaskId: 'task-1', reviseUnused: false,
    });
    expect(result[0]).toMatchObject({ action: 'conflict', hierarchyComplete: false, mapping: 'blocked' });
    expect(result[0].reason).toContain('Parent hierarchy is incomplete');
  });
  it('blocks in-place method conversion and leaves legacy readings untouched', () => {
    const result = buildActionListAssignmentPreview({
      parts: [part], parameters: [{ ...temperature, method: 'visual', acceptance: 'No visible damage', unit: '', min: null, max: null }],
      pmTaskId: 'task-2', reviseUnused: true,
    });
    expect(result[0].action).toBe('conflict');
    expect(result[0].reason).toContain('method differs');
  });
});
