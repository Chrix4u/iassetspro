import { test,expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../../src/lib/create-postgres-adapter';
import { apiCall,getToken,lookupAssetId } from './helpers/api';

test('Repair asset target and strict PM part target are separate',async()=>{
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database');
 test.skip(!isolated,'Do not seed production data');
 const token=await getToken('planner'),requester=await getToken('requester'),assetId=await lookupAssetId(token,'UAT-PUMP-001');
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 const key='CI-TARGET-'+randomUUID().slice(0,8);
 try{
  const asset=await db.asset.findUniqueOrThrow({where:{id:assetId}});
  const assembly=await db.componentRegistry.create({data:{assetId,componentCode:key+'-A',name:'CI assembly',componentType:'assembly'}});
  const part=await db.componentRegistry.create({data:{assetId,parentId:assembly.id,componentCode:key+'-P',name:'CI part',componentType:'part'}});
  const retired=await db.componentRegistry.create({data:{assetId,parentId:assembly.id,componentCode:key+'-R',name:'CI retired part',componentType:'part',lifecycleStatus:'decommissioned'}});
  const mr={title:key+' repair',description:'Fault on asset',assetId,plantId:asset.plantId};
  expect((await apiCall(requester,'POST','/api/maintenance-requests',{...mr,partId:part.id})).status).toBe(400);
  const made=await apiCall(requester,'POST','/api/maintenance-requests',mr);expect(made.status,JSON.stringify(made.data)).toBe(201);
  expect(made.data.data.assetId).toBe(assetId);
  const wo={title:key+' direct WO',assetId,plantId:asset.plantId};
  expect((await apiCall(token,'POST','/api/work-orders',{...wo,type:'corrective',partId:part.id})).status).toBe(400);
  expect((await apiCall(token,'POST','/api/work-orders',{...wo,type:'preventive'})).status).toBe(400);
  expect((await apiCall(token,'POST','/api/work-orders',{...wo,type:'preventive',componentIds:[assembly.id]})).status).toBe(400);
  expect((await apiCall(token,'POST','/api/work-orders',{...wo,type:'preventive',componentIds:[retired.id]})).status).toBe(400);
  expect((await apiCall(token,'POST','/api/work-orders',{...wo,type:'preventive',componentIds:[part.id,retired.id]})).status).toBe(400);
  const repair=await apiCall(token,'POST','/api/work-orders',{...wo,type:'corrective',componentIds:[part.id]});expect(repair.status,JSON.stringify(repair.data)).toBe(201);
  expect(repair.data.data.assetId).toBe(assetId);
  const pm=await apiCall(token,'POST','/api/work-orders',{...wo,type:'preventive',componentIds:[part.id]});expect(pm.status,JSON.stringify(pm.data)).toBe(201);
  expect(await db.workOrderComponent.findMany({where:{workOrderId:pm.data.data.id}})).toEqual([expect.objectContaining({componentRegistryId:part.id})]);
  const schedule={title:key+' PM',assetId,frequencyType:'time_day',frequencyValue:1,frequencyUnit:'months',nextDueDate:new Date(Date.now()+30*86400000).toISOString(),estimatedDuration:1,autoGenerateWO:false,inlineTasks:[{description:'Inspect CI part',taskType:'inspect',estimatedMinutes:15}]};
  expect((await apiCall(token,'POST','/api/pm-schedules',schedule)).status).toBe(400);
  expect((await apiCall(token,'POST','/api/pm-schedules',{...schedule,componentId:assembly.id})).status).toBe(400);
  const saved=await apiCall(token,'POST','/api/pm-schedules',{...schedule,componentId:part.id});expect(saved.status,JSON.stringify(saved.data)).toBe(201);
  expect(saved.data.data.componentId).toBe(part.id);
  // Simulate a historical invalid foreign part reference in isolated CI only.
  const foreignPlant=await db.plant.findFirstOrThrow({where:{id:{not:asset.plantId}}});
  const foreignAsset=await db.asset.create({data:{
   name:key+' foreign asset',assetTag:key+'-FOREIGN-ASSET',categoryId:asset.categoryId,
   plantId:foreignPlant.id,createdById:asset.createdById,specification:'{}',
  }});
  const foreignPart=await db.componentRegistry.create({data:{assetId:foreignAsset.id,componentCode:key+'-FOREIGN',name:'Private foreign plant part '+key,componentType:'part'}});
  const scheduleId=saved.data.data.id;
  await db.pmSchedule.update({where:{id:scheduleId},data:{componentId:foreignPart.id}});
  try{
   const scoped=await fetch(process.env.PLAYWRIGHT_BASE_URL+'/api/pm-schedules/target-readiness',{headers:{Authorization:'Bearer '+token,'X-Plant-ID':asset.plantId!}});
   expect(scoped.status,await scoped.clone().text()).toBe(200);
   const body=(await scoped.json()).data;
   expect(body.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:scheduleId,reason:'Part belongs to another asset',targetName:null,targetCode:null,targetType:null})]));
   expect(JSON.stringify(body)).not.toContain(foreignPart.name);
   expect(JSON.stringify(body)).not.toContain(foreignPart.componentCode);
  }finally{await db.pmSchedule.update({where:{id:scheduleId},data:{componentId:part.id}});}

  // Prove the same target/cadence review includes malformed historical headers
  // and linked tasks, without exposing a foreign target or changing normal data.
  const highest=(await db.pmTask.aggregate({where:{plantId:asset.plantId!},_max:{taskNumber:true}}))._max.taskNumber??0;
  const task=await db.pmTask.create({data:{plantId:asset.plantId!,taskNumber:highest+1,description:key+' review test',taskType:'inspect',createdById:asset.createdById}});
  const linked=await db.pmScheduleTask.create({data:{
    scheduleId,assetId,componentId:part.id,pmTaskId:task.id,
    maintenanceMode:'cbm',pmType:'cbm',basis:null,equipmentState:'running',
  }});
  await db.pmSchedule.update({where:{id:scheduleId},data:{frequencyType:'event'}});
  try{
    const path='/api/pm-schedules/target-readiness?assetId='+encodeURIComponent(assetId);
    const review=await apiCall(token,'GET',path);
    expect(review.status,JSON.stringify(review.data)).toBe(200);
    expect(review.data.data.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({id:scheduleId,reason:'Unsupported schedule recurrence'}),
      expect.objectContaining({id:linked.id,reason:'Unsupported task recurrence'}),
    ]));
    expect(review.data.data.rows.every((row:{assetId:string})=>row.assetId===assetId)).toBe(true);
    const denied=await apiCall(token,'GET','/api/pm-schedules/target-readiness?assetId=');
    expect(denied.status).toBe(400);
  }finally{
    await db.pmSchedule.update({where:{id:scheduleId},data:{frequencyType:'time_day'}});
    await db.pmScheduleTask.update({where:{id:linked.id},data:{isActive:false}});
  }
  const legacy=await db.workOrder.create({data:{woNumber:key+'-LEGACY',title:key+' legacy PM',type:'preventive',status:'draft',assetId,plantId:asset.plantId}});
  const review=await apiCall(token,'GET','/api/pm-schedules/target-readiness');expect(review.status,JSON.stringify(review.data)).toBe(200);
  // Isolated UAT only: use a dedicated administrator with the seeded test hash.
  const seeded=await db.user.findUniqueOrThrow({where:{username:'uat_planner'},select:{passwordHash:true}});
  const adminRole=await db.role.upsert({where:{slug:'admin'},update:{},create:{slug:'admin',name:'Administrator',isSystem:true}});
  const reviewer=await db.user.create({data:{username:key+'-reviewer',email:key+'-reviewer@example.test',fullName:'CI PM Reviewer',passwordHash:seeded.passwordHash,status:'active',userRoles:{create:{roleId:adminRole.id}}}});
  const login=await fetch(process.env.PLAYWRIGHT_BASE_URL+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:reviewer.username,password:'TestPass123!'})});
  expect(login.status).toBe(200);
  const admin=(await login.json()).data.token as string;
  const privileged=await apiCall(admin,'GET','/api/pm-schedules/target-readiness');
  expect(privileged.status,JSON.stringify(privileged.data)).toBe(200);
  const queue=privileged.data.data.workOrderReview;
  expect(queue.total).toBeGreaterThan(0);
  expect(queue.startBlocked).toBeGreaterThan(0);
  expect(queue.rows).toEqual(expect.arrayContaining([expect.objectContaining({id:legacy.id,startBlocked:true})]));
  expect(queue.rows).not.toEqual(expect.arrayContaining([expect.objectContaining({id:pm.data.data.id})]));
  expect((await apiCall(admin,'GET','/api/pm-schedules/target-readiness?workOrderPage=0')).status).toBe(400);
 }finally{await db.$disconnect();}
});
