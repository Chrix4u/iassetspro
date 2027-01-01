import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  apiCall, apiCallWithPlant, getToken, lookupPlantId, lookupUserByKey,
  assignWO, startWO, completeWO, verifyWO, closeWO, logTime,
} from './helpers/api';

test('PM: fresh machine direct meter and calendar assignments survive edits, closeout and export', async ({ request }) => {
  test.setTimeout(180_000);
  let isolated = false;
  try {
    const url = new URL(process.env.DATABASE_URL || '');
    isolated = process.env.CI === 'true' && process.env.PLAYWRIGHT_BASE_URL === 'http://127.0.0.1:3000'
      && url.hostname === '127.0.0.1' && url.username === 'repairs_uat'
      && url.pathname === '/repairs_uat' && url.searchParams.get('schema') === 'public'
      && (!process.env.IASSETSPRO_DEPLOYMENT_PROFILE || process.env.IASSETSPRO_DEPLOYMENT_PROFILE === 'full');
  } catch { /* never run outside this disposable database */ }
  test.skip(!isolated, 'Synthetic full-module Repairs UAT database only');
  const planner = await getToken('planner');
  const manager = await getToken('maintenance_manager');
  const technician = await getToken('tech_single');
  const supervisor = await getToken('supervisor');
  const techId = await lookupUserByKey(planner, 'tech_single');
  const supervisorId = await lookupUserByKey(planner, 'supervisor');
  const plantId = await lookupPlantId(planner, 'PLANT-A');
  const stamp = randomUUID().slice(0, 8);
  const tag = 'CI-PM-EDIT-' + stamp;
  const plannerCall = async (method:string, path:string, body:unknown, status = 200) => {
    const r = await apiCallWithPlant(planner,method,path,plantId,body);
    expect(r.status, method+' '+path+': '+JSON.stringify(r.data)).toBe(status);
    return r.data.data;
  };
  const meterCall = async (method:string, path:string, body:unknown, status = 200) => {
    const r = await apiCallWithPlant(manager,method,path,plantId,body);
    expect(r.status, method+' '+path+': '+JSON.stringify(r.data)).toBe(status);
    return r.data.data;
  };
  const categories = await plannerCall('GET','/api/asset-categories',undefined);
  const asset = await plannerCall('POST','/api/assets',{
    assetTag:tag,name:'Synthetic direct PM commissioning '+stamp,plantId,categoryId:categories[0].id,status:'operational',
  },201);
  const assembly = await plannerCall('POST','/api/component-registry',{
    assetId:asset.id,componentCode:tag+'-ASM',name:'Synthetic drive assembly',componentType:'assembly',criticality:'high',
  },201);
  const part = await plannerCall('POST','/api/component-registry',{
    assetId:asset.id,parentId:assembly.id,componentCode:tag+'-PART',name:'Synthetic drive bearing',componentType:'part',criticality:'high',
  },201);
  const meter = await meterCall('POST',`/api/assets/${asset.id}/meters`,{
    name:'Operating hours '+stamp,unit:'hours',meterType:'runtime',initialValue:1000,
  },201);
  expect(Number(meter.currentValue)).toBe(1000);
  const calendarTask = await plannerCall('POST','/api/pm-tasks',{description:'Calendar check '+stamp,taskType:'mechanical'},201);
  const meterTask = await plannerCall('POST','/api/pm-tasks',{description:'Usage service '+stamp,taskType:'mechanical'},201);
  const calendarDue = new Date(Date.now()-86_400_000).toISOString();
  const shared = {assetId:asset.id,componentId:part.id,activityMode:'servicing',equipmentState:'standstill',estimatedMinutes:20,leadDays:0};
  const calendar = await plannerCall('POST','/api/pm-assignments',{...shared,pmTaskId:calendarTask.id,pmType:'cbm',frequencyType:'time_day',value:7,unit:'days',nextDueDate:calendarDue},201);
  const usage = await plannerCall('POST','/api/pm-assignments',{...shared,pmTaskId:meterTask.id,pmType:'fbm',frequencyType:'meter',value:100,assetMeterId:meter.id},201);
  expect(Number(usage.nextDueReading)).toBe(1100);
  await meterCall('PATCH',`/api/assets/${asset.id}/meters/${meter.id}`,{value:1150,notes:'Synthetic observed reading'});
  const editedCalendar = await plannerCall('PATCH',`/api/pm-assignments/${calendar.id}`,{estimatedMinutes:25});
  const editedUsage = await plannerCall('PATCH',`/api/pm-assignments/${usage.id}`,{estimatedMinutes:30});
  expect(editedCalendar).toMatchObject({basis:'calendar',pmType:'cbm',estimatedMinutes:25});
  expect(new Date(editedCalendar.nextDueDate).toISOString()).toBe(calendarDue);
  expect(editedUsage).toMatchObject({basis:'meter',pmType:'fbm',estimatedMinutes:30});
  // The old behavior incorrectly deferred overdue maintenance to 1250.
  expect(Number(editedUsage.nextDueReading)).toBe(1100);

  const scopedRows = async () => plannerCall('GET','/api/pm-assignments?assetId='+encodeURIComponent(asset.id),undefined);
  const outOfPlant = await getToken('planner_plant_b');
  const denied = await apiCall(outOfPlant,'PATCH',`/api/pm-assignments/${usage.id}`,{estimatedMinutes:99});
  expect(denied.status).toBe(403);
  const generation = await plannerCall('POST','/api/pm-schedules/check-due',{});
  const generated = generation.engines.directAssignments.results.filter((row:any)=>row.assetId===asset.id&&!row.skipped);
  expect(generated.length).toBeGreaterThan(0);
  expect(generated.flatMap((r:any)=>r.assignmentIds).sort()).toEqual([calendar.id,usage.id].sort());
  const replay = await plannerCall('POST','/api/pm-schedules/check-due',{});
  expect(replay.engines.directAssignments.results.filter((row:any)=>row.assetId===asset.id&&!row.skipped)).toHaveLength(0);

  for(const result of generated) {
    const woId = result.workOrderId;
    const wo = await plannerCall('GET',`/api/work-orders/${woId}`,undefined);
    expect(wo.assetId).toBe(asset.id);
    expect(wo.pmScheduleId ?? null).toBeNull();
    expect(wo.status).toBe('draft');
    expect(wo.safetyNotes).toContain('standstill');
    const unassigned = await apiCall(technician,'POST',`/api/work-orders/${woId}/start`,{});
    expect(unassigned.status).toBeGreaterThanOrEqual(400);
    expect(unassigned.status).toBeLessThan(500);
    expect((await plannerCall('GET',`/api/work-orders/${woId}`,undefined)).status).toBe('draft');
    await assignWO(planner,woId,{assignedTo:techId,assignedSupervisorId:supervisorId,teamLeaderId:techId,teamMembers:[{userId:techId,role:'team_leader'}]});
    await startWO(technician,woId);
    const tasks = await apiCall(technician,'GET',`/api/work-orders/${woId}/tasks`);
    expect(tasks.status).toBe(200);
    expect(tasks.data.data.map((row:any)=>row.pmScheduleTaskId).sort()).toEqual([...result.assignmentIds].sort());
    for(const row of tasks.data.data) {
      const completed = await apiCall(technician,'PATCH',`/api/work-orders/${woId}/tasks/${row.id}`,{status:'completed',notes:'Synthetic direct PM task complete'});
      expect(completed.status,JSON.stringify(completed.data)).toBe(200);
    }
    expect((await apiCall(technician,'POST',`/api/work-orders/${woId}/time-logs/stop`,{})).status).toBe(200);
    await logTime(technician,woId,{action:'start',manualHours:0.5,notes:'Synthetic labor'});
    await completeWO(technician,woId,'Synthetic PM closeout');
    await verifyWO(supervisor,woId,5);
    const before = await scopedRows();
    if(result.assignmentIds.includes(usage.id)) expect(Number(before.find((r:any)=>r.id===usage.id).nextDueReading)).toBe(1100);
    if(result.assignmentIds.includes(calendar.id)) expect(new Date(before.find((r:any)=>r.id===calendar.id).nextDueDate).toISOString()).toBe(calendarDue);
    await closeWO(planner,woId);
    expect((await plannerCall('GET',`/api/work-orders/${woId}`,undefined)).status).toBe('closed');
  }
  const after = await scopedRows();
  const afterUsage = after.find((r:any)=>r.id===usage.id);
  const afterCalendar = after.find((r:any)=>r.id===calendar.id);
  expect(Number(afterUsage.nextDueReading)).toBe(1250);
  expect(afterUsage.lastCompletedAt).toBeTruthy();
  expect(new Date(afterCalendar.nextDueDate).getTime()).toBeGreaterThan(Date.now());
  expect(afterCalendar.lastCompletedAt).toBeTruthy();
  const closedReplay = await plannerCall('POST','/api/pm-schedules/check-due',{});
  expect(closedReplay.engines.directAssignments.results.filter((row:any)=>row.assetId===asset.id&&!row.skipped)).toHaveLength(0);

  const csv = await request.get('/api/pm-assignments/compliance/portfolio?plantId='+encodeURIComponent(plantId)+'&windowDays=30&format=csv',{
    headers:{Authorization:'Bearer '+planner,'x-plant-id':plantId},
  });
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  const body = await csv.text();
  expect(body).toContain(tag);
  expect(body).toContain(calendar.id);
});
