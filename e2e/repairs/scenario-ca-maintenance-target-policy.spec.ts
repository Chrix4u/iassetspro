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
  const review=await apiCall(token,'GET','/api/pm-schedules/target-readiness');expect(review.status,JSON.stringify(review.data)).toBe(200);
 }finally{await db.$disconnect();}
});
