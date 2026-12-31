import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { authenticateAs } from './helpers/auth';
import { apiCallWithPlant, getToken, lookupPlantId } from './helpers/api';

test('PM: exact cross-state checkpoints on one commissioned part, issued paper and CSV', async ({ page, context }) => {
  test.setTimeout(150_000);
  if (process.env.CI !== 'true' ||
      process.env.PLAYWRIGHT_BASE_URL !== 'http://127.0.0.1:3000' ||
      !process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')) {
    test.skip(true, 'Creates only synthetic isolated Repairs CI fixtures');
  }
  const token = await getToken('planner');
  const plant = await lookupPlantId(token,'PLANT-A');
  const api = (method: string, path: string, body?: unknown) =>
    apiCallWithPlant(token,method,path,plant,body);
  const call = async (method:string,path:string,body:unknown,expectedStatus:number) => {
    const result = await api(method,path,body);
    expect(result.status, JSON.stringify(result.data)).toBe(expectedStatus);
    return result.data.data;
  };
  const stamp=randomUUID().slice(0,8);
  const machineTag='CI-STATE-'+stamp, machineName='CI operating-state checks '+stamp;
  const categories=await call('GET','/api/asset-categories',undefined,200);
  const machine=await call('POST','/api/assets',{
    name:machineName,assetTag:machineTag,plantId:plant,categoryId:categories[0].id,status:'operational',
  },201);
  const partCode=machineTag+'-P';
  const part=await call('POST','/api/component-registry',{
    componentCode:partCode,name:'Synthetic bearing',componentType:'part',assetId:machine.id,criticality:'high',
  },201);
  const due=new Date(Date.now()+7*86400000).toISOString();
  const tasks: Record<string,{taskId:string;assignmentId:string;pointId:string;pointName:string}>={};
  for (const state of ['running','standstill'] as const) {
    const task=await call('POST','/api/pm-tasks',{description:'CI check '+state+' '+stamp,taskType:'mechanical'},201);
    const assignment=await call('POST','/api/pm-assignments',{
      assetId:machine.id,componentId:part.id,pmTaskId:task.id,pmType:'tbm',activityMode:'inspection',
      equipmentState:state,frequencyType:'time_day',value:1,unit:'weeks',nextDueDate:due,
    },201);
    const pointName=state==='running'?'Running vibration '+stamp:'Stationary guard '+stamp;
    const point=await call('POST','/api/pm-inspections',{
      componentId:part.id,name:pointName,inspectionType:state==='running'?'measurement':'visual',
      frequency:'weekly',nextInspection:due,
      ...(state==='running'?{parameterKey:'vibration',unit:'mm/s',min:0,max:4.5}:{}),
    },201);
    tasks[state]={taskId:task.id,assignmentId:assignment.id,pointId:point.id,pointName};
  }
  const getChecklist=(state:string)=>call('GET','/api/pm-inspections/checklist?assetId='+encodeURIComponent(machine.id)+'&equipmentState='+state,undefined,200);
  const issue=(state:string,pointId:string,taskId?:string)=>api('POST','/api/pm-inspections/sheets',{
    assetId:machine.id,equipmentState:state,requestKey:randomUUID(),
    taskIds:[tasks[state].assignmentId],pointIds:[pointId],
    ...(taskId?{taskPointLinks:[{pmTaskId:taskId,inspectionPointId:pointId}]}:{}),
  });
  for(const state of ['running','standstill']){
    const list=await getChecklist(state);
    expect(list.totalAssignments).toBe(1);
    expect(list.groups[0]).toMatchObject({component:{id:part.id},requiresExplicitTaskMapping:true});
    expect((await issue(state,tasks[state].pointId,tasks[state].taskId)).status).toBe(422);
  }
  const map=(state:string)=>call('PUT','/api/pm-inspections/task-point-links',{
    componentId:part.id,pmTaskId:tasks[state].taskId,pointIds:[tasks[state].pointId],
  },200);
  await map('running');
  // One operating state cannot inherit the other state's mapped checkpoint.
  expect((await issue('standstill',tasks.running.pointId,tasks.standstill.taskId)).status).toBe(422);
  await map('standstill');
  for(const state of ['running','standstill']){
    const other=state==='running'?'standstill':'running';
    const list=await getChecklist(state);
    expect(list.explicitTaskPointLinks).toEqual(expect.arrayContaining([
      {pmTaskId:tasks[state].taskId,inspectionPointId:tasks[state].pointId},
      {pmTaskId:tasks[other].taskId,inspectionPointId:tasks[other].pointId},
    ]));
    expect((await issue(state,tasks[state].pointId)).status,'stale clients must supply exact associations').toBe(409);
    expect((await issue(state,tasks[other].pointId,tasks[state].taskId)).status,'cross-state point rejected').toBe(409);
    const issued=await issue(state,tasks[state].pointId,tasks[state].taskId);
    expect(issued.status,JSON.stringify(issued.data)).toBe(201);
    expect(JSON.parse(issued.data.data.pointIds)).toEqual([tasks[state].pointId]);
    expect(JSON.parse(issued.data.data.taskPointSnapshot)).toEqual([
      {pmTaskId:tasks[state].taskId,inspectionPointId:tasks[state].pointId},
    ]);
  }

  // Verify actual browser layout and downloadable CSV, not just mocked requests.
  await authenticateAs(context,'planner');
  await page.goto('/');
  await page.evaluate(id=>localStorage.setItem('user_plant_id',id),plant);
  await page.goto('/#/pm-action-lists');
  const panel=page.getByTestId('pm-inspection-worksheet');
  await expect(panel).toBeVisible({timeout:30000});
  const choose=panel.getByTestId('pm-inspection-generate-machine').getByRole('combobox').first();
  if(!(await choose.innerText()).includes(machineTag)){
    await choose.click();
    await page.getByPlaceholder('Search...', {exact:true}).fill(machineTag);
    await page.getByText(machineName+' ['+machineTag+']',{exact:true}).last().click();
  }
  await panel.getByRole('button',{name:'Generate Action List'}).click();
  const checklist=page.getByTestId('pm-machine-checklist');
  await expect(checklist.getByRole('heading',{name:'Machine Action List — Running'})).toBeVisible();
  await expect(checklist.getByTestId('pm-industrial-entry-table')).toBeVisible();
  await checklist.getByRole('button',{name:'Detailed cards (advanced)'}).click();
  await checklist.getByRole('button',{name:'By Part',exact:true}).click();
  const cards=checklist.getByTestId('pm-machine-checklist-part');
  await expect(cards.getByText(tasks.running.pointName,{exact:true})).toBeVisible();
  await expect(cards.getByText(tasks.standstill.pointName,{exact:true})).toHaveCount(0);
  const downloadPromise=page.waitForEvent('download');
  await checklist.getByRole('button',{name:'Export CSV',exact:true}).click();
  const download=await downloadPromise;
  const path=await download.path();
  expect(path).toBeTruthy();
  const csv=await readFile(path!,'utf8');
  expect(csv).toContain(tasks.running.pointName);
  expect(csv).not.toContain(tasks.standstill.pointName);
  await page.evaluate(()=>{window.print=()=>undefined;});
  await checklist.getByRole('button',{name:'Print saved Action List readings'}).click();
  const saved=page.getByTestId('pm-machine-print-table');
  await expect(saved.getByText(tasks.running.pointName,{exact:true})).toBeAttached();
  await expect(saved.getByText(tasks.standstill.pointName,{exact:true})).toHaveCount(0);
});
