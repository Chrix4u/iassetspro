import {test,expect} from '@playwright/test';
import {authenticateAs} from './helpers/auth';
import {getToken,apiCall,lookupPlantId,lookupUserByKey,approveMR,convertMR,getWO,startWO,logTime,completeWO,verifyWO,closeWO} from './helpers/api';

test('Standalone Repairs: manual machine without Assets, Inventory, Tools or PM, through verified closure',async({browser})=>{
 test.skip(process.env.REPAIRS_STANDALONE_FIXTURE!=='1','Dedicated standalone acceptance fixture');
 if(process.env.CI!=='true'||!process.env.DATABASE_URL?.includes('/repairs_standalone_uat?schema=public')||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000')throw new Error('Dedicated isolated acceptance fixture required');
 test.setTimeout(150000);
 const planner=await getToken('planner'), requester=await getToken('requester'), supervisor=await getToken('supervisor'), tech=await getToken('tech_single');
 const modules=await apiCall(planner,'GET','/api/modules');expect(modules.status).toBe(200);
 const enabled=modules.data.data.filter((m:{isOperational:boolean})=>m.isOperational).map((m:{code:string})=>m.code);
 for(const code of ['repairs','work_orders','maintenance_requests'])expect(enabled).toContain(code);
 for(const code of ['assets','inventory','tools','pm_schedules'])expect(enabled).not.toContain(code);
 for(const path of ['/api/assets','/api/inventory','/api/tools','/api/pm-schedules','/api/pm-assignments','/api/repairs/material-requests','/api/repairs/tool-requests','/api/work-orders?type=preventive'])expect((await apiCall(planner,'GET',path)).status,path).toBe(403);
 const context=await browser.newContext();
 try{
  await authenticateAs(context,'requester');const page=await context.newPage();
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});await page.goto('/#/create-mr');
   await expect(page.getByPlaceholder('Enter the machine or asset name (not a part)')).toBeVisible({timeout:30000});
   await expect(page.getByRole('button',{name:'Registered Asset',exact:true})).toHaveCount(0);
  }
  const plantId=await lookupPlantId(planner,'PLANT-A'),supervisorId=await lookupUserByKey(planner,'supervisor'),technicianId=await lookupUserByKey(planner,'tech_single');
  const assetName='Standalone pump '+Date.now().toString(36);
  const created=await apiCall(requester,'POST','/api/maintenance-requests',{title:'Standalone corrective repair',description:'Synthetic isolated acceptance fault',assetName,plantId,supervisorId,priority:'high'});
  expect(created.status,JSON.stringify(created.data)).toBe(201);const mrId=created.data.data.id;
  expect(created.data.data).toMatchObject({assetName,assetId:null});
  await approveMR(supervisor,mrId);
  const wo=await convertMR(planner,mrId,{assignedTo:technicianId,assignedSupervisorId:supervisorId,tradeActivity:'mechanical',workOrderType:'corrective',priority:'high'});
  const woId=wo.id;expect(await getWO(planner,woId)).toMatchObject({assetName,assetId:null,status:'assigned'});
  await startWO(tech,woId);
  expect((await apiCall(tech,'POST','/api/work-orders/'+woId+'/time-logs/stop',{})).status).toBe(200);
  await logTime(tech,woId,{action:'start',manualHours:1,notes:'Standalone repair labor'});
  await completeWO(tech,woId,'Repair completed without integrated stock or tools');
  await verifyWO(supervisor,woId,4);await closeWO(planner,woId);
  const closed=await getWO(planner,woId);expect(closed).toMatchObject({status:'closed',isLocked:true,assetName,assetId:null});
  expect(Number(closed.actualHours)).toBeGreaterThanOrEqual(1);
  expect(closed.repairMaterialRequests).toEqual([]);expect(closed.repairToolRequests).toEqual([]);
 }finally{await context.close();}
});
