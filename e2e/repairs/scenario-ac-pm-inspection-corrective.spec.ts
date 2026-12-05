/**
 * UAT-34: End-to-end PM inspection -> corrective WO -> verified planner close.
 *
 * This test runs only in disposable CI Repairs UAT PostgreSQL (not production).
 * It uses the same role-authenticated APIs as planner, technician and supervisor.
 */
import { test, expect } from '@playwright/test';
import {
  apiCall, apiCallWithPlant, assignWO, closeWO, completeWO, getToken, getWO,
  logTime, lookupPlantId, lookupUserByKey, startWO, verifyWO,
} from './helpers/api';

test('UAT-34: newly commissioned machine, real inspection checklist, material custody and verified corrective closeout', async () => {
  test.setTimeout(180_000);
  if (process.env.CI !== 'true' || process.env.PLAYWRIGHT_BASE_URL !== 'http://127.0.0.1:3000' ||
    !process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')) {
    throw new Error('PM inspection acceptance requires disposable Repairs UAT CI');
  }

  const planner = await getToken('planner');
  const technician = await getToken('tech_single');
  const supervisor = await getToken('supervisor');
  const plantId = await lookupPlantId(planner, 'PLANT-A');
  const technicianId = await lookupUserByKey(planner, 'tech_single');
  const supervisorId = await lookupUserByKey(planner, 'supervisor');
  const inventory = await getToken('inventory_manager');
  const store = await getToken('storekeeper');
  const stamp = Date.now().toString(36);
  const assetTag = 'CI-LIFECYCLE-' + stamp;
  const categories = await apiCall(planner, 'GET', '/api/asset-categories');
  expect(categories.status).toBe(200);
  const machine = await apiCallWithPlant(planner, 'POST', '/api/assets', plantId, {
    name: 'CI Lifecycle Pump ' + stamp, assetTag, plantId, categoryId: categories.data.data[0].id,
  });
  expect(machine.status, JSON.stringify(machine.data)).toBe(201);
  const assetId = machine.data.data.id as string;
  const assemblyCode = assetTag + '-A', subassemblyCode = assetTag + '-S', partCode = assetTag + '-P', standstillCode = assetTag + '-G';
  const hierarchy = await apiCallWithPlant(planner, 'POST', '/api/component-registry/bulk', plantId, {
    assetId, rows: [
      { componentCode: assemblyCode, name: 'Drive assembly', componentType: 'assembly', criticality: 'high' },
      { componentCode: subassemblyCode, name: 'Shaft subassembly', componentType: 'subassembly', parentCode: assemblyCode, criticality: 'high' },
      { componentCode: partCode, name: 'Drive bearing', componentType: 'part', parentCode: subassemblyCode, criticality: 'high' },
      { componentCode: standstillCode, name: 'Drive guard', componentType: 'part', parentCode: assemblyCode, criticality: 'medium' },
    ],
  });
  expect(hierarchy.status, JSON.stringify(hierarchy.data)).toBe(201);
  const components = await apiCall(planner, 'GET', '/api/component-registry?assetId=' + encodeURIComponent(assetId) + '&limit=100');
  expect(components.status).toBe(200);
  const rows = components.data.data as Array<{id:string;componentCode:string;parentId:string|null}>;
  const assembly = rows.find(row => row.componentCode === assemblyCode)!;
  const subassembly = rows.find(row => row.componentCode === subassemblyCode)!;
  const component = rows.find(row => row.componentCode === partCode)!;
  const guard = rows.find(row => row.componentCode === standstillCode)!;
  expect(rows).toHaveLength(4);
  expect(assembly.parentId).toBeNull();
  expect(subassembly.parentId).toBe(assembly.id);
  expect(component.parentId).toBe(subassembly.id);
  expect(guard.parentId).toBe(assembly.id);

  // Author distinct real assignments using the same APIs as PM Planning.
  for (const [target, state, description] of [[component,'running','Measure bearing temperature'],[guard,'standstill','Inspect stationary guard']] as const) {
    const task = await apiCallWithPlant(planner,'POST','/api/pm-tasks',plantId,{description:description+' '+stamp,taskType:'mechanical'});
    expect(task.status,JSON.stringify(task.data)).toBe(201);
    const input = {assetId,componentId:target.id,pmTaskId:task.data.data.id,pmType:'tbm',activityMode:'inspection',equipmentState:state,frequencyType:'time_day',value:1,unit:'weeks',nextDueDate:new Date(Date.now()+86400000).toISOString()};
    const assignment = await apiCallWithPlant(planner,'POST','/api/pm-assignments',plantId,input);
    expect(assignment.status,JSON.stringify(assignment.data)).toBe(201);
    expect(assignment.data.data).toMatchObject({assetId,componentId:target.id,equipmentState:state,basis:'calendar'});
  }

  const name = 'UAT PM bearing temperature ' + stamp;
  const dueAt = new Date(Date.now() - 5 * 60_000);
  const plan = await apiCall(planner, 'POST', '/api/pm-inspections', {
    componentId: component!.id,
    name,
    description: 'UAT-34 bearing temperature check; limit 20-80 C.',
    inspectionType: 'measurement',
    frequency: 'weekly',
    parameterKey: 'uat_bearing_temp_' + stamp,
    unit: 'C', min: 20, max: 80,
    nextInspection: dueAt.toISOString(),
  });
  expect(plan.status, JSON.stringify(plan.data)).toBe(201);
  const pointId = String(plan.data.data?.id || '');
  expect(pointId).toBeTruthy();
  const guardPoint = await apiCall(planner,'POST','/api/pm-inspections',{
    componentId:guard.id,name:'CI guard sight check '+stamp,inspectionType:'visual',frequency:'weekly',nextInspection:dueAt.toISOString(),
  });
  expect(guardPoint.status,JSON.stringify(guardPoint.data)).toBe(201);
  for (const [state,target,expectedPoint] of [['running',component,pointId],['standstill',guard,guardPoint.data.data.id]] as const) {
    const checklist = await apiCallWithPlant(planner,'GET','/api/pm-inspections/checklist?assetId='+encodeURIComponent(assetId)+'&equipmentState='+state,plantId);
    expect(checklist.status,JSON.stringify(checklist.data)).toBe(200);
    expect(checklist.data.data.machine.id).toBe(assetId);
    expect(checklist.data.data.equipmentState).toBe(state);
    expect(checklist.data.data.totalAssignments).toBe(1);
    expect(checklist.data.data.groups).toHaveLength(1);
    const group=checklist.data.data.groups[0];
    expect(group.component).toMatchObject({id:target.id,hierarchyComplete:true});
    expect(group.points.map((point:{id:string})=>point.id)).toEqual([expectedPoint]);
  }
  const inspectionPath = '/api/pm-inspections/' + encodeURIComponent(pointId) + '/records';
  const listPath = '/api/pm-inspections?assetId=' + encodeURIComponent(assetId) +
    '&search=' + encodeURIComponent(name);

  async function pointState(extra = '') {
    const result = await apiCall(planner, 'GET', listPath + extra);
    expect(result.status, JSON.stringify(result.data)).toBe(200);
    const item = (result.data.data as Array<any>).find((row) => row.id === pointId);
    expect(item).toBeTruthy();
    return item;
  }

  const previous = await pointState();
  expect(new Date(previous.nextInspection).getTime()).toBe(dueAt.getTime());

  // Early checks and unavailable instruments are evidence, never PM completion.
  const early = await apiCall(technician, 'POST', inspectionPath, {
    requestKey: 'uat-early-' + stamp, inspectionPurpose: 'early_check',
    outcome: 'pass', value: '60',
  });
  expect(early.status, JSON.stringify(early.data)).toBe(201);
  expect(early.data.data).toMatchObject({nextInspection:null,workOrder:null});
  expect(new Date((await pointState()).nextInspection).getTime()).toBe(dueAt.getTime());
  const unavailable = await apiCall(technician, 'POST', inspectionPath, {
    requestKey: 'uat-unmeasured-' + stamp, outcome: 'not_measured',
    findings: 'Instrument unavailable during shift',
  });
  expect(unavailable.status, JSON.stringify(unavailable.data)).toBe(201);
  expect(unavailable.data.data).toMatchObject({nextInspection:null,workOrder:null,record:{result:'not_measured',value:null}});
  expect(new Date((await pointState()).nextInspection).getTime()).toBe(dueAt.getTime());

  // Even when technician selects Pass, an out-of-range instrument value forces
  // Fail and generates exactly one linked draft corrective work order.
  const failedInput = {
    requestKey: 'uat-temp-fail-' + stamp,
    outcome: 'pass',
    value: '120',
    equipmentState: 'running',
    findings: '',
    recommendation: 'Inspect drive bearing temperature and cooling.',
  };
  const failure = await apiCall(technician, 'POST', inspectionPath, failedInput);
  expect(failure.status, JSON.stringify(failure.data)).toBe(201);
  expect(failure.data.data.record.result).toBe('fail');
  expect(failure.data.data.workOrder.status).toBe('draft');
  expect(failure.data.data.awaitingCloseout).toBe(true);
  const woId = String(failure.data.data.workOrder.id);
  expect(woId).toBeTruthy();
  expect(await getWO(planner,woId)).toMatchObject({assetId,type:'corrective'});

  const afterFailure = await pointState('&followUp=open');
  expect(afterFailure.openCorrectiveWorkOrder?.id).toBe(woId);
  expect(new Date(afterFailure.nextInspection).getTime()).toBe(dueAt.getTime());

  // Retrying a previously committed mobile submission must be exactly-once,
  // and the same key may not be reused with different instrument readings.
  const replay = await apiCall(technician, 'POST', inspectionPath, failedInput);
  expect(replay.status).toBe(200);
  expect(replay.data.data.duplicate).toBe(true);
  expect(replay.data.data.record.id).toBe(failure.data.data.record.id);
  const conflicting = await apiCall(technician, 'POST', inspectionPath, {
    ...failedInput, value: '121',
  });
  expect(conflicting.status).toBe(409);

  // A later passing inspection is evidence, not an authorization to cancel a
  // corrective work order or reset this part's due cycle.
  const passing = await apiCall(technician, 'POST', inspectionPath, {
    requestKey: 'uat-temp-pass-' + stamp, outcome: 'pass', value: '60',
  });
  expect(passing.status, JSON.stringify(passing.data)).toBe(201);
  expect(passing.data.data.record.result).toBe('pass');
  expect(passing.data.data.workOrder?.id).toBe(woId);
  expect(passing.data.data.awaitingCloseout).toBe(true);
  const afterPass = await pointState('&followUp=open');
  expect(afterPass.latestRecord.result).toBe('pass');
  expect(afterPass.openCorrectiveWorkOrder?.id).toBe(woId);
  expect(new Date(afterPass.nextInspection).getTime()).toBe(dueAt.getTime());

  // Exercise the full, authenticated Repairs approval/execution process.
  await assignWO(planner, woId, {
    assignedTo: technicianId,
    assignedSupervisorId: supervisorId,
    teamLeaderId: technicianId,
    teamMembers: [{ userId: technicianId, role: 'team_leader' }],
  });
  await startWO(technician, woId);
  const timerStopped = await apiCall(technician, 'POST',
    '/api/work-orders/' + woId + '/time-logs/stop', {});
  expect(timerStopped.status).toBe(200);
  await logTime(technician, woId, {
    action: 'start', manualHours: 0.25,
    notes: 'Bearing cooling inspection corrective work and retest',
  });
  // Continue on the SAME inspection-generated work order, not a second repair.
  const itemCode=assetTag+'-SPARE', itemName='CI Lifecycle seal '+stamp;
  const item=await apiCall(inventory,'POST','/api/inventory',{itemCode,name:itemName,category:'spare_part',unitOfMeasure:'each',currentStock:3,minStockLevel:0,unitCost:85,plantId});
  expect(item.status,JSON.stringify(item.data)).toBe(201);
  const itemId=item.data.data.id;
  const stock=async()=>{
    const response=await apiCallWithPlant(inventory,'GET','/api/inventory?search='+encodeURIComponent(itemCode),plantId);
    expect(response.status).toBe(200);
    return Number(response.data.data.find((row:{id:string})=>row.id===itemId).currentStock);
  };
  expect(await stock()).toBe(3);
  const material=await apiCall(technician,'POST','/api/work-orders/'+woId+'/materials',{itemId,quantity:2,urgency:'high',reason:'CI corrective bearing repair'});
  expect(material.status,JSON.stringify(material.data)).toBe(201);
  const materialId=material.data.data.repairMaterialRequest.id;
  const materialPath='/api/repairs/material-requests/'+materialId;
  for(const [actor,action] of [[supervisor,'supervisor_approve'],[store,'storekeeper_approve']] as const){
    const approval=await apiCall(actor,'POST',materialPath,{action,approvedQuantity:2});
    expect(approval.status,JSON.stringify(approval.data)).toBe(200);
  }
  expect(await stock()).toBe(1);
  const pick=await apiCall(store,'POST','/api/repairs/material-requests/pick',{id:materialId});
  expect(pick.status,JSON.stringify(pick.data)).toBe(200);
  const issue=await apiCall(store,'POST',materialPath,{action:'issue',approvedQuantity:2});
  expect(issue.status,JSON.stringify(issue.data)).toBe(200);
  expect(await stock()).toBe(1);
  const declaration=await apiCall(technician,'POST',materialPath,{action:'declare_usage',consumedQty:1,wastedQty:0,returnQty:1,notes:'CI one consumed, one serviceable return'});
  expect(declaration.status,JSON.stringify(declaration.data)).toBe(200);
  const reconciled=await apiCall(store,'POST','/api/repairs/material-requests/reconcile',{id:materialId,consumedQty:1,wastedQty:0,returnCondition:'serviceable',notes:'CI physical return confirmation'});
  expect(reconciled.status,JSON.stringify(reconciled.data)).toBe(200);
  expect(reconciled.data.data.materialRequest).toMatchObject({status:'closed',quantityIssued:2,consumedQty:1,quantityReturned:1});
  expect(await stock()).toBe(2);
  const materialReport=await apiCall(planner,'GET','/api/repairs/material-requests/reconciliation-report?itemName='+encodeURIComponent(itemName));
  expect(materialReport.status,JSON.stringify(materialReport.data)).toBe(200);
  expect(materialReport.data.data.details).toEqual(expect.arrayContaining([expect.objectContaining({id:materialId,issuedQty:2,returnedQty:1,isReconciled:true})]));
  await completeWO(technician, woId,
    'Corrective cooling action completed and bearing temperature retested.');
  expect((await getWO(planner, woId)).status).toBe('completed');
  expect(new Date((await pointState()).nextInspection).getTime()).toBe(dueAt.getTime());

  await verifyWO(supervisor, woId, 5);
  expect((await getWO(planner, woId)).status).toBe('verified');
  expect(new Date((await pointState()).nextInspection).getTime()).toBe(dueAt.getTime());

  await closeWO(planner, woId);
  expect((await getWO(planner, woId)).status).toBe('closed');
  const closedPoint = await pointState('&followUp=none');
  expect(closedPoint.openCorrectiveWorkOrder).toBeNull();
  expect(new Date(closedPoint.nextInspection).getTime()).toBeGreaterThan(dueAt.getTime());

  // Replaying the initial failed inspection after verified closure must not
  // resurrect the old WO or create a second corrective job.
  const closedReplay = await apiCall(technician, 'POST', inspectionPath, failedInput);
  expect(closedReplay.status).toBe(200);
  expect(closedReplay.data.data.duplicate).toBe(true);
  expect(closedReplay.data.data.awaitingCloseout).toBe(false);
  expect(closedReplay.data.data.workOrder).toBeNull();

  // Race the same globally unique request key across TWO different points.
  // Exactly one evidence record must commit and the other must receive 409,
  // not a database unique-constraint failure or a second condition reading.
  const second = await apiCall(planner, 'POST', '/api/pm-inspections', {
    componentId:component!.id,name:'UAT PM second check '+stamp,
    inspectionType:'measurement',frequency:'weekly',
    parameterKey:'uat_bearing_temp_second_'+stamp,unit:'C',min:20,max:80,
    nextInspection:dueAt.toISOString(),
  });
  expect(second.status, JSON.stringify(second.data)).toBe(201);
  const secondPath='/api/pm-inspections/'+encodeURIComponent(second.data.data.id)+'/records';
  const raceInput={requestKey:'uat-race-'+stamp,outcome:'pass',value:'61',inspectionPurpose:'early_check'};
  const raced=await Promise.all([
    apiCall(technician,'POST',inspectionPath,raceInput),
    apiCall(technician,'POST',secondPath,raceInput),
  ]);
  expect(raced.map(r=>r.status).sort()).toEqual([201,409]);
  const winner=raced.find(r=>r.status===201)!;
  // Read the actual audit rows from the explicitly isolated fixture only.
  const {PrismaClient}=await import('@prisma/client');
  const {createAdapter}=await import('../../src/lib/create-postgres-adapter');
  const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
  try {
    const ids=[early.data.data.record.id,unavailable.data.data.record.id,winner.data.data.record.id];
    const audits=await db.auditLog.findMany({where:{entityType:'component_inspection_record',entityId:{in:ids}}});
    expect(audits).toHaveLength(3);
    for(const audit of audits){
      const details=JSON.parse(audit.newValues!);
      expect(details.dueCycleUpdated).toBe(false);
      expect(details.nextInspection).toBeNull();
      expect(details.inspectionPurpose).toBe(audit.entityId===unavailable.data.data.record.id?'routine':'early_check');
    }
    expect(await db.componentInspectionRecord.count({where:{requestKey:raceInput.requestKey}})).toBe(1);
    expect(await db.componentConditionReading.count({where:{
      componentId:component!.id,parameterKey:{in:['uat_bearing_temp_'+stamp,'uat_bearing_temp_second_'+stamp]},value:61,
    }})).toBe(1);
  } finally { await db.$disconnect(); }
});