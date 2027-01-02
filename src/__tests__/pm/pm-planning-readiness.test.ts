import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const servicePath = path.resolve(process.cwd(), 'src/services/pm/planningReadiness.service.ts');

async function loadService() {
  expect(existsSync(servicePath), 'PM planning readiness service should exist').toBe(true);
  return import(pathToFileURL(servicePath).href);
}

describe('PM planning readiness', () => {
  it('never counts another inventory ID as requested or issued solely by an identical label', async () => {
    const { buildPmPlanningReadiness } = await loadService();
    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1', assignedTo: 'tech-1',
      assignedSupervisorId: 'sup-1', departmentId: 'mechanical',
      suggestedParts: JSON.stringify([{itemId:'actual-bearing',itemName:'Bearing 6205',quantity:2}]),
      materialRequests: [
        {itemId:'different-bearing',itemName:'Bearing 6205',status:'issued',quantityIssued:2},
      ],
      tasks: [{estimatedMinutes:30,requiredParts:'[]'}],
    });
    expect(result.resources.requestCoverage.materials.requestedCount).toBe(0);
    expect(result.resources.lifecycle.materials.entries[0].stage).toBe('not_submitted');
  });
  it('requires the exact catalog item when a task names an explicit inventory ID', async () => {
    const { buildPmPlanningReadiness } = await loadService();
    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1', assignedTo: 'tech-1',
      assignedSupervisorId: 'sup-1', departmentId: 'mechanical',
      suggestedParts: JSON.stringify([
        { itemId: 'wrong-bearing', itemName: 'Bearing 6205', requirementLabel: 'Bearing 6205', quantity: 2 },
        { itemId: 'exact-seal', itemName: 'Renamed catalog seal', quantity: 1 },
      ]),
      tasks: [
        { estimatedMinutes: 30, requiredParts: JSON.stringify([
          { itemId: 'required-bearing', partName: 'Bearing 6205' },
          { itemId: 'exact-seal', partName: 'Original seal name' },
        ]) },
      ],
    });
    expect(result.resources.unresolvedPartLabels).toEqual(['Bearing 6205']);
    expect(result.warnings.map((warning: { code: string }) => warning.code)).toContain('unmapped_parts');
  });

  it('summarizes checklist requirements and separates mapped from unresolved resources', async () => {
    const { buildPmPlanningReadiness } = await loadService();

    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1',
      assignedTo: 'tech-1',
      assignedSupervisorId: 'supervisor-1',
      departmentId: 'dept-1',
      requiredSkills: JSON.stringify(['Mechanical', 'Lubrication']),
      requiredTools: JSON.stringify(['Torque wrench', 'Grease gun']),
      suggestedParts: JSON.stringify([
        { itemId: 'part-1', itemName: 'Bearing 6205', itemCode: 'BRG-6205', quantity: 2 },
      ]),
      suggestedTools: JSON.stringify([
        { toolId: 'tool-1', toolName: 'Torque Wrench', toolCode: 'TW-01', quantity: 1 },
      ]),
      tasks: [
        { requiredParts: JSON.stringify(['Bearing 6205', 'Food-grade grease']), estimatedMinutes: 30 },
        { requiredParts: JSON.stringify([{ partName: 'Seal kit', quantity: 1, unit: 'set' }]), estimatedMinutes: 20 },
        { requiredParts: JSON.stringify(['bearing 6205']), estimatedMinutes: null },
      ],
    });

    expect(result.checklist).toEqual({ taskCount: 3, estimatedMinutes: 50 });
    expect(result.requiredSkills).toEqual(['Mechanical', 'Lubrication']);
    expect(result.resources.mappedPartCount).toBe(1);
    expect(result.resources.mappedToolCount).toBe(1);
    expect(result.resources.unresolvedPartLabels).toEqual(['Food-grade grease', 'Seal kit']);
    expect(result.resources.unresolvedToolLabels).toEqual(['Grease gun']);
    expect(result.blockingIssues).toEqual([]);
    expect(result.readyForPlanning).toBe(true);
  });

  it('reports unestimated PM work without pretending missing labour is zero', async () => {
    const { buildPmPlanningReadiness } = await loadService();
    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1', assignedTo: 'tech-1', assignedSupervisorId: 'supervisor-1',
      departmentId: 'dept-1', requiredSkills: null, requiredTools: null,
      tasks: [
        { estimatedMinutes: 75 }, { estimatedMinutes: null },
        { estimatedMinutes: 0 }, { estimatedMinutes: -40 },
      ],
    });
    expect(result.checklist).toEqual({ taskCount: 4, estimatedMinutes: 75 });
    expect(result.workloadEstimate).toEqual({
      knownMinutes: 75, unestimatedTaskCount: 3, complete: false,
    });
    expect(result.warnings.map((w: {code:string}) => w.code)).toContain('effort_estimate_missing');
    expect(result.readyForPlanning).toBe(true);
  });

  it('tracks mapped recommendations that entered Repairs requests and flags rejected or missing coverage', async () => {
    const { buildPmPlanningReadiness } = await loadService();

    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1',
      assignedTo: 'tech-1',
      assignedSupervisorId: 'supervisor-1',
      departmentId: 'dept-1',
      repairsOperational: true,
      requiredSkills: null,
      requiredTools: JSON.stringify(['Torque Wrench', 'Grease Gun']),
      suggestedParts: JSON.stringify([
        { itemId: 'part-1', itemName: 'Bearing 6205', itemCode: 'BRG-6205', quantity: 2 },
        { itemId: 'part-2', itemName: 'Seal Kit', itemCode: 'SEAL-01', quantity: 1 },
      ]),
      suggestedTools: JSON.stringify([
        { toolId: 'tool-1', toolName: 'Torque Wrench', toolCode: 'TW-01', quantity: 1 },
        { toolId: 'tool-2', toolName: 'Grease Gun', toolCode: 'GG-01', quantity: 1 },
      ]),
      materialRequests: [
        { itemId: 'part-1', itemName: 'Bearing 6205', status: 'pending' },
        { itemId: 'part-2', itemName: 'Seal Kit', status: 'rejected' },
      ],
      toolRequests: [
        { toolId: 'tool-1', toolName: 'Torque Wrench', status: 'supervisor_approved' },
      ],
      tasks: [
        { requiredParts: JSON.stringify([{ itemId: 'part-1', partName: 'Bearing 6205' }]), estimatedMinutes: 20 },
        { requiredParts: JSON.stringify([{ itemId: 'part-2', partName: 'Seal Kit' }]), estimatedMinutes: 10 },
      ],
    });

    expect(result.resources.requestCoverage).toEqual({
      materials: {
        recommendedCount: 2,
        requestedCount: 1,
        outstandingLabels: ['Seal Kit'],
      },
      tools: {
        recommendedCount: 2,
        requestedCount: 1,
        outstandingLabels: ['Grease Gun'],
      },
    });
    expect(result.warnings.map((warning: { code: string }) => warning.code)).toEqual([
      'materials_not_requested',
      'tools_not_requested',
    ]);
  });

  it('resolves a PM requirement through explicit mapping provenance even when catalog names differ', async () => {
    const { buildPmPlanningReadiness } = await loadService();

    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1',
      assignedTo: 'tech-1',
      assignedSupervisorId: 'supervisor-1',
      departmentId: 'dept-1',
      requiredSkills: null,
      requiredTools: JSON.stringify(['Insulation tester']),
      suggestedParts: JSON.stringify([
        {
          itemId: 'grease-1',
          itemName: 'Kluberfood NH1 94-402',
          itemCode: 'LUB-0042',
          requirementLabel: 'Food-grade grease',
          quantity: 1,
        },
      ]),
      suggestedTools: JSON.stringify([
        {
          toolId: 'meter-1',
          toolName: 'Megger MIT420/2',
          toolCode: 'ELT-019',
          requirementLabel: 'Insulation tester',
          quantity: 1,
        },
      ]),
      tasks: [{ requiredParts: JSON.stringify(['Food-grade grease']), estimatedMinutes: 15 }],
    });

    expect(result.resources.unresolvedPartLabels).toEqual([]);
    expect(result.resources.unresolvedToolLabels).toEqual([]);
  });

  it('flags missing accountable planning assignments without treating free-text resources as hard blockers', async () => {
    const { buildPmPlanningReadiness } = await loadService();

    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1',
      assignedTo: null,
      assignedSupervisorId: null,
      departmentId: null,
      requiredSkills: null,
      requiredTools: JSON.stringify(['Insulation tester']),
      suggestedParts: null,
      suggestedTools: null,
      tasks: [{ requiredParts: JSON.stringify(['Fuse 10A']), estimatedMinutes: 15 }],
    });

    expect(result.readyForPlanning).toBe(false);
    expect(result.blockingIssues.map((issue: { code: string }) => issue.code)).toEqual([
      'technician_missing',
      'supervisor_missing',
      'department_missing',
    ]);
    expect(result.warnings.map((warning: { code: string }) => warning.code)).toEqual([
      'unmapped_parts',
      'unmapped_tools',
    ]);
  });

  it('requires an accountable planner even when the execution assignments are otherwise complete', async () => {
    const { buildPmPlanningReadiness } = await loadService();

    const result = buildPmPlanningReadiness({
      plannerId: null,
      assignedTo: 'tech-1',
      assignedSupervisorId: 'supervisor-1',
      departmentId: 'dept-1',
      requiredSkills: null,
      requiredTools: null,
      suggestedParts: null,
      suggestedTools: null,
      tasks: [{ requiredParts: null, estimatedMinutes: 10 }],
    });

    expect(result.readyForPlanning).toBe(false);
    expect(result.blockingIssues.map((issue: { code: string }) => issue.code)).toEqual(['planner_missing']);
  });

  it('fails closed when the canonical Repairs execution module is unavailable', async () => {
    const { buildPmPlanningReadiness } = await loadService();

    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1',
      assignedTo: 'tech-1',
      assignedSupervisorId: 'supervisor-1',
      departmentId: 'dept-1',
      repairsOperational: false,
      requiredSkills: null,
      requiredTools: null,
      suggestedParts: null,
      suggestedTools: null,
      tasks: [{ requiredParts: null, estimatedMinutes: 10 }],
    });

    expect(result.readyForPlanning).toBe(false);
    expect(result.blockingIssues.map((issue: { code: string }) => issue.code)).toEqual(['repairs_module_unavailable']);
  });

  it('warns on a PM work order with no checklist but does not invent a hard requirement', async () => {
    const { buildPmPlanningReadiness } = await loadService();

    const result = buildPmPlanningReadiness({
      plannerId: 'planner-1',
      assignedTo: 'tech-1',
      assignedSupervisorId: 'supervisor-1',
      departmentId: 'dept-1',
      requiredSkills: null,
      requiredTools: null,
      suggestedParts: 'not-json',
      suggestedTools: 'not-json',
      tasks: [],
    });

    expect(result.readyForPlanning).toBe(true);
    expect(result.warnings.map((warning: { code: string }) => warning.code)).toContain('checklist_empty');
    expect(result.resources.unresolvedPartLabels).toEqual([]);
    expect(result.resources.unresolvedToolLabels).toEqual([]);
  });
});
