import { test, expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../../src/lib/create-postgres-adapter';
import { executeVendorOperation } from '../../src/lib/vendor-entitlement-service';
import { parseVendorManifest } from '../../src/lib/vendor-entitlement-plan';

test('Fresh company: first administrator, vendor grant and standalone Repairs activation',async({request})=>{
 test.skip(process.env.REPAIRS_FRESH_INSTALL_FIXTURE!=='1','Dedicated fresh installation fixture');
 const url=process.env.DATABASE_URL;
 if(process.env.CI!=='true'||!url||new URL(url).hostname!=='127.0.0.1'||new URL(url).pathname!=='/repairs_fresh_install_uat'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000')throw new Error('Dedicated isolated installation required');
 test.setTimeout(120000);
 const db=new PrismaClient({adapter:createAdapter(url)});
 try{
  expect(await db.user.count()).toBe(0);
  const ready=await request.get('/api/setup/first-admin');expect(ready.status()).toBe(200);expect((await ready.json()).data).toMatchObject({setupRequired:true,constantsReady:true});
  const password='Aa1!'+randomBytes(24).toString('hex');
  const credentials={username:'fixture-admin',email:'fixture-admin@example.invalid',fullName:'Installation Fixture Admin',password,confirmPassword:password};
  const firstAdmin=await request.post('/api/setup/first-admin',{data:credentials});expect(firstAdmin.status(),await firstAdmin.text()).toBe(201);
  expect((await request.post('/api/setup/first-admin',{data:credentials})).status()).toBe(409);
  const login=await request.post('/api/auth/login',{data:{username:credentials.username,password}});expect(login.status()).toBe(200);const headers={authorization:'Bearer '+(await login.json()).data.token};
  const profile=await request.put('/api/company-profile',{headers,data:{companyName:'Isolated commissioning fixture',isSetupComplete:true}});expect(profile.status()).toBe(200);const company=(await profile.json()).data;
  const catalog=async()=>{const res=await request.get('/api/modules',{headers});expect(res.status()).toBe(200);return (await res.json()).data as {id:string;code:string;isOperational:boolean;isLicensed:boolean}[];};
  const enabled=async()=>(await catalog()).filter(m=>m.isOperational).map(m=>m.code).sort();
  expect(await enabled()).toEqual(['core','modules']);
  const codes=['repairs','maintenance_requests','work_orders'];expect((await catalog()).map(m=>m.code).sort()).toEqual(['core','modules']);
  const repair=await db.systemModule.findUniqueOrThrow({where:{code:'repairs'},select:{id:true}});
  const patch=(id:string,data:Record<string,boolean>)=>request.patch('/api/modules/'+id,{headers,data});
  expect((await patch(repair.id,{isActive:true})).status()).toBe(403);
  expect((await patch(repair.id,{isEnabled:true})).status()).toBe(400);
  const actor=await db.user.create({data:{username:'fixture-vendor-audit',email:'fixture-vendor@example.invalid',fullName:'Isolated vendor audit actor',passwordHash:'unusable-fixture',isVendorAdmin:true,status:'active'}});
  const now=Date.now();const manifest=parseVendorManifest({database:'repairs_fresh_install_uat',companyId:company.id,actorId:actor.id,reference:'fixture-contract',changes:codes.map(code=>({code,action:'grant',validFrom:new Date(now-60000).toISOString(),validUntil:new Date(now+86400000).toISOString()}))});
  const preview=await executeVendorOperation(db,manifest,'--preview');await executeVendorOperation(db,manifest,'--apply',preview.digest);
  expect(await enabled()).toEqual(['core','modules']);
  const entries=await catalog();
  for(const code of codes){const entry=entries.find(m=>m.code===code)!;expect(entry).toMatchObject({isLicensed:true,isOperational:false});expect((await patch(entry.id,{isActive:false})).status()).toBe(403);const activated=await patch(entry.id,{isEnabled:true});expect(activated.status()).toBe(200);expect((await activated.json()).data).toMatchObject({isLicensed:true,isOperational:true});const off=await patch(entry.id,{isEnabled:false});expect(off.status()).toBe(200);expect((await off.json()).data).toMatchObject({isLicensed:true,isOperational:false});expect((await patch(entry.id,{isEnabled:true})).status()).toBe(200);}
  expect(await enabled()).toEqual(['core','maintenance_requests','modules','repairs','work_orders']);
  for(const path of ['/api/assets','/api/inventory','/api/tools','/api/pm-schedules','/api/digital-twin-scenes','/api/work-orders?type=preventive'])expect((await request.get(path,{headers})).status(),path).toBe(403);
  expect((await request.get('/api/work-orders',{headers})).status()).toBe(200);
  expect((await request.get('/api/maintenance-requests',{headers})).status()).toBe(200);
  expect(await db.auditLog.count({where:{userId:actor.id,entityType:'vendor_entitlement'}})).toBe(3);
  expect(await db.workOrder.count()).toBe(0);
 }finally{await db.$disconnect();}
});
