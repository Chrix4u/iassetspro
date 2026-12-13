import {test,expect} from '@playwright/test';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {executeVendorOperation} from '../../src/lib/vendor-entitlement-service';
import {parseVendorManifest} from '../../src/lib/vendor-entitlement-plan';
import {authenticateAs} from './helpers/auth';
import {getToken,apiCall,apiCallWithPlant,lookupPlantId,lookupUserByKey,approveMR,convertMR,getWO,startWO,logTime,completeWO,verifyWO,closeWO} from './helpers/api';

test('Standalone Repairs: manual machine without Assets, Inventory, Tools or PM, through verified closure',async({browser,request},testInfo)=>{
 test.skip(process.env.REPAIRS_STANDALONE_FIXTURE!=='1','Dedicated standalone acceptance fixture');
 if(process.env.CI!=='true'||!process.env.DATABASE_URL||new URL(process.env.DATABASE_URL).hostname!=='127.0.0.1'||new URL(process.env.DATABASE_URL).pathname!=='/repairs_standalone_uat'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000')throw new Error('Dedicated isolated acceptance fixture required');
 test.setTimeout(210000);
 const planner=await getToken('planner'), requester=await getToken('requester'), supervisor=await getToken('supervisor'), tech=await getToken('tech_single');
 const modules=await apiCall(planner,'GET','/api/modules');expect(modules.status).toBe(200);
 const enabled=modules.data.data.filter((m:{isOperational:boolean})=>m.isOperational).map((m:{code:string})=>m.code);
 for(const code of ['repairs','work_orders','maintenance_requests'])expect(enabled).toContain(code);
 for(const code of ['assets','inventory','tools','pm_schedules','digital_twin'])expect(enabled).not.toContain(code);
 for(const path of ['/api/assets','/api/inventory','/api/tools','/api/pm-schedules','/api/pm-assignments','/api/digital-twin-scenes','/api/v1/digital-twins','/api/smart-anatomy/models','/api/reliability/metrics','/api/simulation/scenarios','/api/repairs/material-requests','/api/repairs/tool-requests','/api/work-orders?type=preventive'])expect((await apiCall(planner,'GET',path)).status,path).toBe(403);
 // Exercise the actual dynamic license lifecycle, not just a preseeded state.
 let registered:{id:string;name:string;assetTag:string;plantId:string};
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 try{
  const seeded=await db.user.findUniqueOrThrow({where:{username:'uat_planner'},select:{passwordHash:true}});
  const role=await db.role.upsert({where:{slug:'admin'},update:{},create:{slug:'admin',name:'Administrator',isSystem:true}});
  const stamp=Date.now().toString(36);
  const adminUser=await db.user.create({data:{username:'standalone-admin-'+stamp,email:'standalone-admin-'+stamp+'@example.test',fullName:'Standalone CI Admin',passwordHash:seeded.passwordHash,status:'active',userRoles:{create:{roleId:role.id}}}});
  const login=await request.post('/api/auth/login',{data:{username:adminUser.username,password:'TestPass123!'}});
  expect(login.status()).toBe(200);const admin=(await login.json()).data.token as string;
  const catalog=await apiCall(admin,'GET','/api/modules');expect(catalog.status).toBe(200);
  // Rehearse the exact licensed-but-inactive Repairs state seen at the pilot.
  const repairModule=catalog.data.data.find((m:{code:string})=>m.code==='repairs');
  expect(repairModule).toMatchObject({isLicensed:true,isOperational:true});
  const repairPath='/api/modules/'+repairModule.id;
  expect((await apiCall(admin,'PATCH',repairPath,{isEnabled:false})).data.data).toMatchObject({isLicensed:true,isOperational:false});
  expect((await apiCall(requester,'PATCH',repairPath,{isEnabled:true})).status).toBe(403);
  expect((await apiCall(planner,'GET','/api/repairs/kpi')).status).toBe(403);
  expect((await apiCall(planner,'GET','/api/repairs/machines')).status).toBe(403);
  const activationContext=await browser.newContext();
  try{
   await activationContext.addInitScript(token=>localStorage.setItem('eam_token',token),admin);
   const page=await activationContext.newPage();
   await page.setViewportSize({width:390,height:844});
   await page.goto('/#/settings-modules');
   const activate=page.getByRole('switch',{name:'Activate '+repairModule.name,exact:true});
   await expect(activate).toBeEnabled({timeout:30000});
   await activate.click();
   await expect(page.getByRole('switch',{name:'Deactivate '+repairModule.name,exact:true})).toBeChecked({timeout:30000});
   await expect.poll(async()=>{const res=await apiCall(admin,'GET','/api/modules');return res.data.data.find((m:{code:string})=>m.code==='repairs')?.isOperational;}).toBe(true);
   expect((await apiCall(requester,'GET','/api/modules')).data.data.some((m:{code:string})=>m.code==='repairs')).toBe(true);
  }finally{await activationContext.close();}
  const assetModule=catalog.data.data.find((m:{code:string})=>m.code==='assets');
  expect(assetModule).toMatchObject({isLicensed:true,isOperational:false});
  expect((await apiCall(requester,'GET','/api/modules')).data.data.some((m:{code:string})=>m.code==='assets')).toBe(false);
  const path='/api/modules/'+assetModule.id;
  const set=async(body:unknown)=>{const result=await apiCall(admin,'PATCH',path,body);expect(result.status,JSON.stringify(result.data)).toBe(200);return result.data.data;};
  expect(await set({isEnabled:true})).toMatchObject({isLicensed:true,isOperational:true});
  expect((await apiCall(planner,'GET','/api/assets')).status).toBe(200);
  expect((await apiCall(requester,'GET','/api/modules')).data.data.some((m:{code:string})=>m.code==='assets')).toBe(true);
  expect(await set({isEnabled:false})).toMatchObject({isLicensed:true,isOperational:false});
  expect((await apiCall(planner,'GET','/api/assets')).status).toBe(403);
  for(const isActive of [false,true])expect((await apiCall(admin,'PATCH',path,{isActive})).status).toBe(403);
  const profiles=await db.companyProfile.findMany({take:2});expect(profiles.length).toBeLessThanOrEqual(1);
  const company=profiles[0]??await db.companyProfile.create({data:{companyName:'Standalone CI installation'}});
  const vendor=await db.user.create({data:{username:'standalone-vendor-'+stamp,email:'standalone-vendor-'+stamp+'@example.invalid',fullName:'Standalone CI vendor audit',passwordHash:'unusable-fixture',status:'active',isVendorAdmin:true}});
  const apply=async(change:unknown)=>{const manifest=parseVendorManifest({database:'repairs_standalone_uat',companyId:company.id,actorId:vendor.id,reference:'standalone-ci-contract',changes:[change]});const preview=await executeVendorOperation(db,manifest,'--preview');await executeVendorOperation(db,manifest,'--apply',preview.digest);};
  await apply({code:'assets',action:'revoke'});
  expect((await apiCall(admin,'GET','/api/modules')).data.data.some((m:{code:string})=>m.code==='assets')).toBe(false);
  expect((await apiCall(admin,'PATCH',path,{isEnabled:true})).status).toBe(400);
  const now=Date.now();
  await apply({code:'assets',action:'grant',validFrom:new Date(now-60000).toISOString(),validUntil:new Date(now+86400000).toISOString()});
  expect((await apiCall(admin,'GET','/api/modules')).data.data.find((m:{code:string})=>m.code==='assets')).toMatchObject({isLicensed:true,isEnabled:false,isOperational:false});
  expect((await apiCall(planner,'GET','/api/assets')).status).toBe(403);
  expect((await apiCall(requester,'GET','/api/modules')).data.data.some((m:{code:string})=>m.code==='assets')).toBe(false);
  const plantId=await lookupPlantId(planner,'PLANT-A'),otherPlantId=await lookupPlantId(admin,'PLANT-B');
  // Capture the real standalone registration form only in this disposable CI fixture.
  const guideContext=await browser.newContext();
  try{
   await guideContext.addInitScript(token=>localStorage.setItem('eam_token',token),admin);
   const guidePage=await guideContext.newPage();
   for(const width of [1440,390]){
    await guidePage.setViewportSize({width,height:900});
    await guidePage.goto('/#/create-mr');
    await guidePage.getByRole('button',{name:'Select registered machine',exact:true}).click({timeout:30000});
    await guidePage.getByRole('button',{name:'Register machine',exact:true}).click();
    await expect(guidePage.getByText('Basic machine registration',{exact:true})).toBeVisible();
    await guidePage.getByLabel('Machine name *',{exact:true}).fill('Example Printing Press');
    await guidePage.getByLabel('Machine code *',{exact:true}).fill('EXAMPLE-PR-001');
    await guidePage.getByLabel('Plant *',{exact:true}).selectOption(plantId);
    await guidePage.getByLabel('Location (optional)',{exact:true}).fill('Example production line');
    const form=guidePage.getByRole('dialog',{name:'Create Maintenance Request'});
    await guidePage.getByLabel('Machine name *',{exact:true}).scrollIntoViewIfNeeded();
    await form.screenshot({path:testInfo.outputPath('actual-standalone-machine-register-'+(width===390?'mobile':'desktop')+'.png'),animations:'disabled'});
    await guidePage.getByRole('button',{name:'Cancel registration',exact:true}).click();
   }
   // Do not save either illustrative registration.
  }finally{await guideContext.close();}
  const input={name:'Pilot registered machine '+stamp,assetTag:'pilot-'+stamp,plantId,location:'Line 1'};
  expect((await apiCall(requester,'POST','/api/repairs/machines',input)).status).toBe(403);
  expect((await apiCall(admin,'POST','/api/repairs/machines',{...input,parentId:'forbidden'})).status).toBe(400);
  const create=await apiCall(admin,'POST','/api/repairs/machines',input);
  expect(create.status,JSON.stringify(create.data)).toBe(201);registered=create.data.data;
  expect(registered).toMatchObject({name:input.name,assetTag:input.assetTag.toUpperCase(),plantId});
  expect((await apiCall(admin,'POST','/api/repairs/machines',input)).status).toBe(409);
  const model=await db.asset.findUniqueOrThrow({where:{id:registered.id},select:{parentId:true,specification:true}});
  expect(model).toEqual({parentId:null,specification:'{}'});
  const visible=await apiCall(requester,'GET','/api/repairs/machines?search='+encodeURIComponent(input.assetTag));
  expect(visible.status).toBe(200);expect(visible.data.data).toEqual(expect.arrayContaining([expect.objectContaining({id:registered.id})]));
  expect((await apiCall(planner,'GET','/api/assets')).status).toBe(403);
  const other=await apiCall(admin,'POST','/api/repairs/machines',{...input,assetTag:'other-'+stamp,plantId:otherPlantId});
  expect(other.status).toBe(201);
  const scoped=await apiCallWithPlant(requester,'GET','/api/repairs/machines?id='+other.data.data.id,plantId);
  expect(scoped.status).toBe(200);expect(scoped.data.data).toEqual([]);
 }finally{await db.$disconnect();}
 const context=await browser.newContext();
 try{
  await authenticateAs(context,'requester');const page=await context.newPage();
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:900});await page.goto('/#/create-mr');
   await expect(page.getByPlaceholder('Enter the machine or asset name (not a part)')).toBeVisible({timeout:30000});
   await expect(page.getByRole('button',{name:'Registered Asset',exact:true})).toHaveCount(0);
   const form=page.getByRole('dialog',{name:'Create Maintenance Request'});
   await page.getByPlaceholder('Brief description of the issue').fill('Example motor overheating');
   await page.getByPlaceholder('Enter the machine or asset name (not a part)').fill('Example Printing Press');
   await form.screenshot({path:testInfo.outputPath('actual-standalone-manual-request-'+(width===390?'mobile':'desktop')+'.png'),animations:'disabled'});

   await page.getByRole('button',{name:'Select registered machine',exact:true}).click();
   await expect(page.getByText('Registered machine',{exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Register machine',exact:true})).toHaveCount(0);
   await form.screenshot({path:testInfo.outputPath('actual-standalone-registered-request-'+(width===390?'mobile':'desktop')+'.png'),animations:'disabled'});

   await page.getByRole('button',{name:'Enter machine manually',exact:true}).click();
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
  const linked=await apiCall(requester,'POST','/api/maintenance-requests',{title:'Registered machine corrective repair',description:'Isolated acceptance',assetId:registered!.id,plantId,supervisorId,priority:'high'});
  expect(linked.status,JSON.stringify(linked.data)).toBe(201);
  expect(linked.data.data).toMatchObject({assetId:registered!.id,assetName:registered!.name});
  await approveMR(supervisor,linked.data.data.id);
  const plannedStart=new Date(Date.now()+3600000).toISOString(),plannedEnd=new Date(Date.now()+7200000).toISOString();
  const conversion=await apiCall(planner,'POST','/api/maintenance-requests/'+linked.data.data.id+'/convert',{assignedTo:technicianId,assignedSupervisorId:supervisorId,tradeActivity:'mechanical',workOrderType:'corrective',priority:'high',plannedStart,plannedEnd});
  expect(conversion.status,JSON.stringify(conversion.data)).toBeGreaterThanOrEqual(200);
  expect(conversion.status).toBeLessThan(300);
  const scheduled=await getWO(planner,conversion.data.data.id);
  expect(scheduled).toMatchObject({assetId:registered!.id,assetName:registered!.name,plannedStart,plannedEnd,type:'corrective'});
  const requests=await apiCall(requester,'GET','/api/maintenance-requests?assetId='+registered!.id);
  expect(requests.status).toBe(200);expect(requests.data.data.map((r:{id:string})=>r.id)).toEqual([linked.data.data.id]);
  const orders=await apiCall(planner,'GET','/api/work-orders?assetId='+registered!.id);
  expect(orders.status).toBe(200);expect(orders.data.data.map((r:{id:string})=>r.id)).toEqual([scheduled.id]);
  expect((await apiCallWithPlant(planner,'GET','/api/work-orders?assetId='+registered!.id,await lookupPlantId(planner,'PLANT-B'))).data.data).toEqual([]);

  // Combined Assets + Repairs + Reports remains an isolated acceptance scenario.
  // The previously registered machine must retain its identity after Assets activation.
  expect(await set({isEnabled:true})).toMatchObject({isLicensed:true,isOperational:true});
  const assets=await apiCall(admin,'GET','/api/assets?topLevelOnly=true&search='+encodeURIComponent(registered!.assetTag));
  expect(assets.status).toBe(200);
  expect(assets.data.data).toEqual(expect.arrayContaining([expect.objectContaining({id:registered!.id,assetTag:registered!.assetTag})]));
  await apply({code:'reports',action:'grant',validFrom:new Date(now-60000).toISOString(),validUntil:new Date(now+86400000).toISOString()});
  const reportModule=(await apiCall(admin,'GET','/api/modules')).data.data.find((m:{code:string})=>m.code==='reports');
  expect(reportModule).toMatchObject({isLicensed:true});
  expect((await apiCall(admin,'PATCH','/api/modules/'+reportModule.id,{isEnabled:true})).status).toBe(200);
  const filtered=await apiCall(admin,'GET','/api/repairs/reports/detailed?plantId='+plantId+'&assetId='+registered!.id+'&status='+scheduled.status);
  expect(filtered.status,JSON.stringify(filtered.data)).toBe(200);
  expect(filtered.data.summary.totalWorkOrders).toBe(1);
  const empty=await apiCall(admin,'GET','/api/repairs/reports/detailed?plantId='+plantId+'&assetId=nonexistent-test-machine&status='+scheduled.status);
  expect(empty.status).toBe(200);expect(empty.data.summary.totalWorkOrders).toBe(0);
  expect((await apiCall(admin,'GET','/api/pm-schedules')).status).toBe(403);
  expect((await apiCall(admin,'GET','/api/work-orders?type=preventive')).status).toBe(403);
  // Restore the isolated fixture's standalone state.
  expect((await apiCall(admin,'PATCH','/api/modules/'+reportModule.id,{isEnabled:false})).status).toBe(200);
  expect(await set({isEnabled:false})).toMatchObject({isLicensed:true,isOperational:false});



 }finally{await context.close();}
});
