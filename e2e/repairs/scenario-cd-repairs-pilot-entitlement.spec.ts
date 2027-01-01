import {test,expect} from '@playwright/test';
import {getToken,apiCall,lookupAssetId,lookupPlantId} from './helpers/api';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {REPAIRS_PILOT_MODULES} from '../../src/lib/installation-profile';
import {getModuleLicenseDisplay} from '../../src/lib/module-license-display';

test('Repairs pilot: licensed PM hidden and forbidden to admin, planner and cron; repair remains operational',async({page,context,request})=>{
 test.skip(process.env.IASSETSPRO_DEPLOYMENT_PROFILE!=='repairs-pilot','Dedicated pilot CI step only');
 if(process.env.CI!=='true'||!process.env.DATABASE_URL?.includes('/repairs_pilot_uat?schema=public')||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000')throw Error('Dedicated pilot fixture required');
 test.setTimeout(120000);
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 try{
  const repairLicense=await db.systemModule.findUniqueOrThrow({where:{code:'repairs'}});
  const licensed=await db.systemModule.findUniqueOrThrow({where:{code:'pm_schedules'},include:{companyModules:true}});
  expect(licensed.isSystemLicensed).toBe(true);expect(licensed.companyModules.some(row=>row.isActive&&row.isEnabled&&row.licensedAt)).toBe(true);
  const planner=await getToken('planner');
  const seeded=await db.user.findUniqueOrThrow({where:{username:'uat_planner'},select:{passwordHash:true}});
  const role=await db.role.upsert({where:{slug:'admin'},update:{},create:{slug:'admin',name:'Administrator',isSystem:true}});
  const stamp=Date.now().toString(36);
  const adminUser=await db.user.create({data:{username:'pilot-admin-'+stamp,email:'pilot-admin-'+stamp+'@example.test',fullName:'Pilot CI Admin',passwordHash:seeded.passwordHash,status:'active',userRoles:{create:{roleId:role.id}}}});
  const login=await request.post('/api/auth/login',{data:{username:adminUser.username,password:'TestPass123!'}});
  expect(login.status()).toBe(200);const admin=(await login.json()).data.token as string;
  const paths=['/api/pm-schedules','/api/pm-assignments','/api/pm-tasks','/api/pm-templates','/api/pm-triggers','/api/pm-inspections','/api/pm-analytics','/api/pm-guide','/api/pm-automation/status','/api/production-orders','/api/ai/copilot','/api/modules/'+licensed.id];
  for(const token of [admin,planner]){
   const modules=await apiCall(token,'GET','/api/modules');expect(modules.status).toBe(200);
   expect(modules.data.data.every((m:{code:string;installationProfile:string})=>REPAIRS_PILOT_MODULES.has(m.code)&&m.installationProfile==='repairs-pilot')).toBe(true);
   expect(modules.data.data.some((m:{code:string})=>m.code==='repairs')).toBe(true);
   const activation=await apiCall(token,'GET','/api/modules?view=activation');expect(activation.status).toBe(200);
   expect(activation.data.data.every((m:{code:string})=>REPAIRS_PILOT_MODULES.has(m.code))).toBe(true);
   expect(activation.data.data.some((m:{code:string})=>m.code==='pm_schedules')).toBe(false);
   for(const path of paths)expect((await apiCall(token,'GET',path)).status,path).toBe(403);
   expect((await apiCall(token,'PATCH','/api/modules/'+licensed.id,{isActive:true,isEnabled:true})).status).toBe(403);
   expect((await apiCall(token,'POST','/api/pm-schedules/check-due',{})).status).toBe(403);
  }
  const cron=await request.post('/api/pm-schedules/check-due-cron',{headers:{'x-pm-cron-secret':process.env.PM_CRON_SECRET!},data:{}});
  expect(cron.status()).toBe(403);
  const assetId=await lookupAssetId(planner,'UAT-PUMP-001'),plantId=await lookupPlantId(planner,'PLANT-A');
  expect((await apiCall(planner,'POST','/api/work-orders',{assetId,plantId,title:'Forbidden PM '+stamp,type:'preventive'})).status).toBe(403);
  expect((await apiCall(planner,'GET','/api/work-orders?type=preventive')).status).toBe(403);
  const wo=await apiCall(planner,'POST','/api/work-orders',{assetId,plantId,title:'Allowed repair '+stamp,type:'corrective'});
  expect(wo.status,JSON.stringify(wo.data)).toBe(201);
  expect(wo.data.data).toMatchObject({assetId,type:'corrective'});
  expect((await apiCall(planner,'PUT','/api/work-orders/'+wo.data.data.id,{type:'predictive'})).status).toBe(403);
  await context.addInitScript(token=>localStorage.setItem('eam_token',token),admin);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/#/settings-modules');
  await expect(page.getByRole('main').getByRole('heading',{name:'Module Activation',exact:true})).toBeVisible({timeout:30000});
  const repairCard=page.getByRole('main').locator('[data-slot="card"]').filter({has:page.getByText('repairs',{exact:true})});
  await expect(repairCard.getByText('License expiry',{exact:true})).toBeVisible();
  const expectedExpiry=getModuleLicenseDisplay({isCore:false,validFrom:repairLicense.validFrom?.toISOString(),validUntil:repairLicense.validUntil?.toISOString()}).expiry;
  await expect(repairCard.getByText(expectedExpiry,{exact:true})).toBeVisible();
  await expect(page.getByRole('main').getByRole('switch')).toHaveCount(0);
  await expect(page.getByRole('main').getByText('pm_schedules',{exact:true})).toHaveCount(0);
  await page.goto('/#/maintenance-work-orders');
  await expect(page.getByRole('main').getByRole('heading',{name:'Work Orders',exact:true})).toBeVisible({timeout:30000});
  await expect(page.getByText(/PM drafts awaiting planner/)).toHaveCount(0);
  await page.goto('/#/pm-schedules');
  await expect(page.getByRole('main').getByRole('heading',{name:'PM Schedules',exact:true})).toHaveCount(0);
  await expect.poll(()=>page.url()).not.toContain('#/pm-schedules');
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#/maintenance-work-orders');
  await expect(page.getByRole('main').getByRole('heading',{name:'Work Orders',exact:true})).toBeVisible({timeout:30000});
  await expect(page.getByText(/PM drafts awaiting planner/)).toHaveCount(0);
  if(process.env.IASSETSPRO_MODULE_RENEWALS_ENABLED==='true'){
   if(!await db.companyProfile.count())await db.companyProfile.create({data:{companyName:'Synthetic renewal test company',isSetupComplete:true}});
   await page.goto('/#/settings-modules');
   await expect(page.getByRole('heading',{name:'Module renewals',exact:true})).toBeVisible({timeout:30000});
   await expect(page.getByLabel('Select all eligible')).toBeEnabled();
   await page.getByLabel('Select all eligible').check();
   const bulkButton=page.getByRole('button',{name:/Request renewal \(\d+\)/});
   await expect(bulkButton).toBeEnabled();
   await bulkButton.click();
   await expect(page.getByRole('dialog').getByRole('heading',{name:'Review renewal request'})).toBeVisible();
   const submit=page.getByRole('dialog').getByRole('button',{name:'Submit request'});
   await submit.click();
   await expect(page.getByText('Pending Lightworld review',{exact:true})).toBeVisible({timeout:15000});
   const requests=await apiCall(admin,'GET','/api/modules/renewals');expect(requests.status).toBe(200);
   const observed=requests.data.data.find((r:{status:string;items:{code:string}[]})=>r.status==='pending');expect(observed.items.length).toBeGreaterThanOrEqual(2);
   expect(observed.items.every((m:{code:string})=>REPAIRS_PILOT_MODULES.has(m.code))).toBe(true);
   expect((await apiCall(admin,'POST','/api/modules/renewals',{requestId:'d2f99f10-c390-489d-a089-cb3195e5f211',months:3,moduleIds:[licensed.id]})).status).toBe(409);
   await page.setViewportSize({width:390,height:844});await expect(page.getByRole('heading',{name:'Module renewals',exact:true})).toBeVisible();
   await expect(page.getByText('Pending Lightworld review',{exact:true})).toBeVisible();
   expect((await db.systemModule.findUniqueOrThrow({where:{code:'repairs'}})).validUntil).toEqual(repairLicense.validUntil);
  }
  expect(await db.pmSchedule.count()).toBe(0);expect(await db.pmScheduleTask.count()).toBe(0);
  expect(await db.workOrder.count({where:{type:{in:['preventive','predictive']}}})).toBe(0);
 }finally{await db.$disconnect();}
});
