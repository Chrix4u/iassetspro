import {test,expect} from '@playwright/test';
import {randomUUID,createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PrismaClient} from '@prisma/client';
import sharp from 'sharp';
import {createAdapter} from '../../src/lib/create-postgres-adapter';
import {getToken,lookupPlantId} from './helpers/api';
import {authenticateAs} from './helpers/auth';

test('UAT: protected illustration code markers navigate machine, assembly and terminal part',async({request,page,context})=>{
 const root=process.env.IASSETSPRO_CAD_STORAGE_ROOT;
 const isolated=process.env.CI==='true'&&process.env.DATABASE_URL?.includes('/repairs_uat?schema=public')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000'&&root===process.env.RUNNER_TEMP+'/iassetspro-private-cad-uat';
 if(process.env.CI==='true'&&!isolated)throw Error('Requires isolated Repairs UAT database and storage');
 test.skip(!isolated,'Synthetic illustration fixtures never enter production');
 test.setTimeout(120000);
 const planner=await getToken('planner'),engineer=await getToken('engineer_a');
 const plantId=await lookupPlantId(planner,'PLANT-A');
 const auth=(token:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plantId});
 const p=auth(planner),a=auth(engineer),suffix=randomUUID().slice(0,8);
 const categories=await request.get('/api/asset-categories',{headers:p});
 expect(categories.status()).toBe(200);
 const name='CI illustration machine '+suffix;
 const created=await request.post('/api/assets',{headers:p,data:{name,assetTag:'CI-ILL-'+suffix,categoryId:(await categories.json()).data[0].id,plantId}});
 expect(created.status(),await created.text()).toBe(201);
 const assetId=(await created.json()).data.id,assemblyCode='CI-ILL-'+suffix+'-A01',partCode=assemblyCode+'-P01';
 const added=await request.post('/api/component-registry/bulk',{headers:p,data:{assetId,rows:[
  {name:'CI illustration assembly',componentCode:assemblyCode,componentType:'assembly',criticality:'medium'},
  {name:'CI illustration bearing',componentCode:partCode,parentCode:assemblyCode,componentType:'part',criticality:'medium'}
 ]}});
 expect(added.status(),await added.text()).toBe(201);
 const rows=(await (await request.get('/api/component-registry?assetId='+assetId,{headers:a})).json()).data;
 const assembly=rows.find((r:{componentCode:string})=>r.componentCode===assemblyCode),part=rows.find((r:{componentCode:string})=>r.componentCode===partCode);
 expect(assembly?.id).toBeTruthy();expect(part?.id).toBeTruthy();
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 try{
  const bytes=await sharp({create:{width:480,height:320,channels:3,background:'#334155'}}).png().toBuffer();
  const meta={width:480,height:320,size:bytes.length,checksum:createHash('sha256').update(bytes).digest('hex'),mimeType:'image/png',verified:false,provider:'synthetic-ci-fixture'};
  const records: Array<{id:string;imageUrl:string}>=[];
  for(const componentId of [null,assembly.id,part.id]){
   const id=randomUUID(),imageUrl='/api/component-visuals/specialist?id='+id;
   await writeFile(join(root!,id+'.illustration'),bytes,{mode:0o600,flag:'wx'});
   records.push(await db.componentVisual.create({data:{id,assetId,componentId,visualType:'ai_realistic',title:'Synthetic CI illustration — no provider call',imageUrl,sourceProvider:'specialist_ai',cameraData:JSON.stringify(meta),isPrimary:true,description:'Reference-only CI fixture'}}));
  }
  expect((await request.get(records[0].imageUrl)).status()).toBe(401);
  const image=await request.get(records[0].imageUrl,{headers:a});
  expect(image.status(),await image.text()).toBe(200);expect((await image.body()).equals(bytes)).toBe(true);
  const foreign=await getToken('plant_b_user');
  const readinessUrl='/api/component-visuals/specialist?status=1&assetId='+encodeURIComponent(assetId);
  expect((await request.get(readinessUrl)).status()).toBe(401);
  expect((await request.get(readinessUrl,{headers:{Authorization:'Bearer '+foreign}})).status()).not.toBe(200);
  const readiness=await request.get(readinessUrl,{headers:a});
  expect(readiness.status(),await readiness.text()).toBe(200);
  const localStatus=(await readiness.json()).data;
  expect(localStatus.entitlementVerified).toBe(false);
  for(const cap of ['image','economyImage','vision']){
   expect(localStatus[cap].entitlementVerified).toBe(false);
   expect(Object.keys(localStatus[cap]).sort()).toEqual(['entitlementVerified','model','provider','referenceSupported','resolutions','state']);
  }
  const stale=await request.post('/api/component-visuals/specialist',{headers:a,multipart:{assetId,visualType:'ai_realistic',authorized:'true',expectedProvider:'stale-provider',expectedModel:'stale-model'}});
  expect(stale.status(),await stale.text()).toBe(409);
  expect((await request.get(records[0].imageUrl,{headers:{Authorization:'Bearer '+foreign}})).status()).not.toBe(200);
  // Seed only the second step's annotation, through the actual authorized API.
  const second=await request.patch('/api/component-visuals',{headers:a,data:{id:records[1].id,expectedHotspotData:null,hotspotData:[{componentId:part.id,x:.5,y:.5}]}});
  expect(second.status(),await second.text()).toBe(200);
  const wrong=await request.patch('/api/component-visuals',{headers:a,data:{id:records[0].id,expectedHotspotData:null,hotspotData:[{componentId:part.id,x:.5,y:.5}]}});
  expect(wrong.status()).toBe(400);
  await authenticateAs(context,'engineer_a');
  await page.setViewportSize({width:833,height:900});
  await page.goto('/');
  await page.evaluate(id=>localStorage.setItem('user_plant_id',id),plantId);
  await page.goto('/#/asset-detail?id='+assetId);
  await page.getByRole('tab',{name:'Visual Explorer',exact:true}).click();
  await page.getByRole('tab',{name:'AI Realistic',exact:true}).click();
  const editor=page.getByTestId('illustration-marker-editor');
  await expect(editor).toBeVisible({timeout:30000});
  await editor.getByText('Map component codes on AI illustration',{exact:true}).click();
  const rendered=page.getByRole('img',{name:name+' visualization',exact:true});
  await expect(rendered).toBeVisible();
  const generation=page.getByTestId('specialist-illustration-controls');
  await generation.locator('summary').click();
  await expect(generation.getByTestId('illustration-provider-readiness')).toContainText('Configuration check only.');
  if(localStatus.image.state==='disabled'&&localStatus.economyImage.state==='disabled'){
   await expect(generation.getByRole('button',{name:'Generate specialist illustration'})).toHaveCount(0);
   await expect(generation.getByRole('button',{name:'Generate AI visual'})).toHaveCount(0);
  }
  await generation.locator('summary').click();
  await expect.poll(()=>rendered.evaluate((el:HTMLImageElement)=>el.complete&&el.naturalWidth===480)).toBe(true);
  // Stub only the external inference response; the protected bytes and
  // marker save/read below still use the real application and database.
  await page.route('**/api/component-visuals/specialist',async route=>{
   if(route.request().method()!=='PATCH')return route.continue();
   expect(route.request().postDataJSON()).toMatchObject({id:records[0].id,expectedHotspotData:null,authorized:true});
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:{id:records[0].id,expectedHotspotData:null,markers:[{componentId:assembly.id,x:.25,y:.35}],note:'Synthetic vision response'}})});
  });
  await editor.getByRole('button',{name:'Suggest markers with AI vision'}).click();
  await page.getByRole('alertdialog',{name:'Suggest illustration markers with AI vision?'}).getByRole('button',{name:'Request suggestions'}).click();
  await expect(editor.getByRole('status')).toContainText('1 provisional suggestions returned');
  expect((await db.componentVisual.findUniqueOrThrow({where:{id:records[0].id}})).hotspotData).toBeNull();
  await editor.getByRole('combobox',{name:'Illustration marker component'}).click();
  await page.getByRole('option').filter({hasText:assemblyCode}).click();
  await expect(editor.getByRole('button',{name:'Stop placing markers'})).toBeVisible();
  const placement=page.getByRole('button',{name:'Place hotspot at clicked image position'});
  await expect(placement).toBeVisible();
  await placement.click();
  const save=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/component-visuals'&&r.request().method()==='PATCH');
  await editor.getByRole('button',{name:'Save illustration markers'}).click();
  const saved=await save;expect(saved.status(),await saved.text()).toBe(200);
  const marker=(await saved.json()).data;
  expect(JSON.parse(marker.hotspotData)[0]).toMatchObject({componentId:assembly.id});
  expect((await request.patch('/api/component-visuals',{headers:a,data:{id:records[0].id,expectedHotspotData:null,hotspotData:[]}})).status()).toBe(409);
  const first=page.getByRole('button',{name:'Inspect CI illustration assembly',exact:true});
  await expect(first).toHaveText(assemblyCode);
  await first.click();
  await expect(page.getByRole('img',{name:'CI illustration assembly visualization',exact:true})).toBeVisible();
  const child=page.getByRole('button',{name:'Inspect CI illustration bearing',exact:true});
  await expect(child).toHaveText(partCode);await child.click();
  await expect(page.getByRole('img',{name:'CI illustration bearing visualization',exact:true})).toBeVisible();
  await expect(page.getByText(/Lowest registered level reached/)).toBeVisible();
  await page.getByRole('group',{name:'Explorer panels'}).getByRole('button',{name:'Details',exact:true}).click();
  await expect(page.getByText('Selected item',{exact:true})).toBeVisible();
  await expect(page.getByText('Selected item',{exact:true}).locator('xpath=../..').getByText(partCode,{exact:true})).toBeVisible();
 }finally{await db.$disconnect();}
});
