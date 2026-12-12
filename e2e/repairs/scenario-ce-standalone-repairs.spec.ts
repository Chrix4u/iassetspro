import {test,expect} from '@playwright/test';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {executeVendorOperation} from '../../src/lib/vendor-entitlement-service';
import {parseVendorManifest} from '../../src/lib/vendor-entitlement-plan';
import {authenticateAs} from './helpers/auth';
import {getToken,apiCall,lookupPlantId,lookupUserByKey,approveMR,convertMR,getWO,startWO,logTime,completeWO,verifyWO,closeWO} from './helpers/api';

test('Standalone Repairs: manual machine without Assets, Inventory, Tools or PM, through verified closure',async({browser,request})=>{
 test.skip(process.env.REPAIRS_STANDALONE_FIXTURE!=='1','Dedicated standalone acceptance fixture');
 if(process.env.CI!=='true'||!process.env.DATABASE_URL||new URL(process.env.DATABASE_URL).hostname!=='127.0.0.1'||new URL(process.env.DATABASE_URL).pathname!=='/repairs_standalone_uat'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000')throw new Error('Dedicated isolated acceptance fixture required');
 test.setTimeout(150000);
 const planner=await getToken('planner'), requester=await getToken('requester'), supervisor=await getToken('supervisor'), tech=await getToken('tech_single');
 const modules=await apiCall(planner,'GET','/api/modules');expect(modules.status).toBe(200);
 const enabled=modules.data.data.filter((m:{isOperational:boolean})=>m.isOperational).map((m:{code:string})=>m.code);
 for(const code of ['repairs','work_orders','maintenance_requests'])expect(enabled).toContain(code);
 for(const code of ['assets','inventory','tools','pm_schedules','digital_twin'])expect(enabled).not.toContain(code);
 for(const path of ['/api/assets','/api/inventory','/api/tools','/api/pm-schedules','/api/pm-assignments','/api/digital-twin-scenes','/api/v1/digital-twins','/api/smart-anatomy/models','/api/reliability/metrics','/api/simulation/scenarios','/api/repairs/material-requests','/api/repairs/tool-requests','/api/work-orders?type=preventive'])expect((await apiCall(planner,'GET',path)).status,path).toBe(403);
 // Exercise the actual dynamic license lifecycle, not just a preseeded state.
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
 }finally{await db.$disconnect();}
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
