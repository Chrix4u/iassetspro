import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../src/lib/create-postgres-adapter';
import {initialDraftSelection,normalizeMachineDraft} from '../src/lib/assets/machine-draft-preview';
import type {NameResearch} from '../src/lib/assets/name-first-research';

test('reviewed machine proposal: one-time import, linked assemblies and retained evidence',async({request,page,context})=>{
 if(process.env.CI!=='true'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000'||!process.env.DATABASE_URL?.includes('/platform_e2e?schema=public'))throw Error('Requires isolated platform CI');
 test.setTimeout(180000);
 const login=await request.post('/api/auth/login',{data:{username:'admin',password:'admin123'}});
 expect(login.status()).toBe(200);
 const user=(await login.json()).data,headers={Authorization:'Bearer '+user.token};
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 try{
  const [p,c]=await Promise.all([request.get('/api/plants',{headers}),request.get('/api/asset-categories',{headers})]);
  expect(p.status()).toBe(200);expect(c.status()).toBe(200);
  const plants=(await p.json()).data;expect(plants.length).toBeGreaterThanOrEqual(2);
  const plant=plants[1],category=(await c.json()).data[0],suffix=Date.now().toString();
  const h=await request.post('/api/hierarchy-systems',{headers,data:{name:'CI discovery '+suffix,code:'CDA'+suffix,purpose:'functional_location',codeMode:'generated',isPrimary:false,levels:[{order:1,label:'CI installation',allowAssetAssignment:true}]}});
  expect(h.status(),await h.text()).toBe(201);const system=(await h.json()).data;
  const loc=await request.post('/api/functional-locations',{headers,data:{hierarchySystemId:system.id,hierarchyLevelId:system.levels[0].id,name:'CI installation '+suffix,codeSegment:'CDA'+suffix,plantId:plant.id}});
  expect(loc.status(),await loc.text()).toBe(201);
  const location=(await loc.json()).data;
  const binding={machineName:'CI name-first pump',machineCode:'CI-AI-'+suffix,plantId:plant.id,categoryId:category.id,functionalLocationId:location.id};
  const research:NameResearch={status:'complete',provider:'zai',note:'Synthetic CI fixture, not external provider results',candidates:[{title:'Synthetic reference fixture',url:'https://www.skf.com/fixture.pdf',host:'www.skf.com',snippet:'Synthetic fixture only',published:null,kind:'manual',identityMatch:false}]};
  const machine=normalizeMachineDraft({name:binding.machineName,description:'Synthetic CI proposal',manufacturer:'Candidate only',model:'CI model',specification:{},criticality:'medium',purchaseCost:0,expectedLifeYears:0,subsystems:[{name:'Drive',description:'Candidate assembly',criticality:'medium',sourceRefs:[1],components:[{name:'Motor',description:'Candidate motor',criticality:'medium',specification:{},sourceRefs:[1],spareParts:[{name:'Bearing',code:'',category:'spare_part',unit:'each',unitCost:0,minStock:0,maxStock:0,supplier:'',specification:{},sourceRefs:[1]}]}]}],pmTemplates:[]},research);
  const previewId=randomUUID(),selection=initialDraftSelection(machine),endpoint='/api/assets/ai-generate';
  await db.auditLog.create({data:{userId:user.user.id,plantId:plant.id,entityType:'ai_asset_preview',entityId:previewId,action:'preview',newValues:JSON.stringify({binding,machine,research})}});
  const input={...binding,action:'commit',acknowledgeUnverified:true,previewId,selection};
  expect(await db.asset.count({where:{assetTag:binding.machineCode}})).toBe(0);
  expect((await request.post(endpoint,{headers,data:{...input,action:undefined}})).status()).toBe(400);
  expect((await request.post(endpoint,{headers,data:{...input,previewId:randomUUID()}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers,data:{...input,machineCode:binding.machineCode+'-OTHER'}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers,data:{...input,selection:{assemblies:[],includePm:true}}})).status()).toBe(400);
  // Browser review with a synthetic, server-persisted provider fixture. Only
  // preview response is stubbed; the actual commit is validated against DB below.
  await context.addInitScript(({token,plantId})=>{localStorage.setItem('eam_token',token);localStorage.setItem('user_plant_id',plantId);},{token:user.token,plantId:plants[0].id});
  // Request the actual isolated test hierarchy for this fixture rather than
  // altering the primary hierarchy shared by other platform tests.
  await page.route('**/api/functional-locations?**',async route=>{
    const url=new URL(route.request().url());
    if(url.searchParams.get('plantId')!==plant.id)return route.continue();
    url.searchParams.set('hierarchySystemId',system.id);
    return route.continue({url:url.href});
  });
  let submitted:typeof selection|undefined;
  let savedResult:unknown;
  const longName='Industrial Textile Stenter Machine used for fabric drying, heat setting, width control and finishing — synthetic layout fixture';
  await page.route('**/api/assets/ai-generate',async route=>{
    const payload=route.request().postDataJSON();
    expect(route.request().headers()['x-plant-id']).toBe(plant.id);
    expect(payload).toMatchObject(binding);
    if(payload.action==='preview')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:{previewId,expiresAt:new Date(Date.now()+30*60*1000).toISOString(),machine,research}})});
    submitted=payload.selection;
    if(savedResult)return route.fulfill({status:201,contentType:'application/json',body:JSON.stringify(savedResult)});
    return route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({success:false,error:'Synthetic review submission captured for concurrent API acceptance'})});
  });
  await page.goto('/#/assets-machines');
  await expect(page.getByRole('heading',{name:'Asset Register',exact:true})).toBeVisible({timeout:30000});
  await page.getByRole('button',{name:'AI Generate',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Machine Name *',{exact:true}).fill(binding.machineName);
  await dialog.getByLabel('Internal Machine Code (optional)',{exact:true}).fill(binding.machineCode);
  await dialog.getByRole('combobox',{name:'Select plant',exact:true}).click();
  await page.getByPlaceholder('Search plants...').fill(plant.name);
  await page.getByRole('option').filter({hasText:plant.name}).first().click();
  await dialog.getByRole('combobox',{name:'Select category',exact:true}).click();
  await page.getByPlaceholder('Search categories...').fill(category.name);
  await page.getByRole('option').filter({hasText:category.name}).first().click();
  await dialog.getByRole('combobox',{name:'Installation Location Path *',exact:true}).click();
  await page.getByRole('option').filter({hasText:location.name}).click();
  await dialog.locator('#ai-draft-acknowledgment').check();
  await dialog.getByRole('button',{name:'Generate engineering proposal',exact:true}).click();
  const review=page.getByTestId('machine-draft-review');
  await expect(review).toBeVisible();
  await review.getByRole('button',{name:'Add assembly',exact:true}).click();
  await expect(review.getByRole('button',{name:'Import reviewed draft'})).toBeDisabled();
  await review.getByLabel('Assembly new 1',{exact:true}).fill('Reviewer cooling assembly');
  await review.getByLabel('Component new 1.new 2',{exact:true}).fill('Reviewer fan');
  await review.getByRole('button',{name:'Add spare proposal'}).last().click();
  await review.getByLabel('Part new 1.new 2.new 3',{exact:true}).fill('Reviewer coupling');
  await expect(review.getByText(/excluded after identity or hierarchy edits/)).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect.poll(async()=>review.evaluate(el=>el.scrollWidth<=el.clientWidth+3)).toBe(true);
  await review.getByRole('button',{name:'Import reviewed draft'}).click();
  await expect(review.getByRole('alert')).toContainText('Synthetic review submission captured');
  expect(submitted).toBeTruthy();
  expect(submitted!.assemblies[1]).toEqual({index:-1,name:'Reviewer cooling assembly',components:[{index:-2,name:'Reviewer fan',parts:[{index:-3,name:'Reviewer coupling'}]}]});
  input.selection=submitted!;
  // Actual atomic import race using the reviewer-selected browser payload.
  const race=await Promise.all([request.post(endpoint,{headers,data:input}),request.post(endpoint,{headers,data:input})]);
  expect(race.map(r=>r.status()).sort(),await Promise.all(race.map(r=>r.text()))+'').toEqual([201,409]);
  const actualResult=await race.find(r=>r.status()===201)!.json();
  const imported=actualResult.data.asset;
  savedResult={...actualResult,data:{...actualResult.data,asset:{...imported,name:longName,manufacturer:'Synthetic '+ 'LongManufacturer'.repeat(8),model:'Model'+ 'LongModel'.repeat(10)},research,identityCandidates:{manufacturer:'Synthetic '+ 'LongManufacturer'.repeat(8),model:'Model'+ 'LongModel'.repeat(10)}}};
  await review.getByRole('button',{name:'Import reviewed draft'}).click();
  const result=page.getByTestId('ai-machine-result');
  await expect(result.getByText(longName,{exact:true})).toBeVisible();
  for(const viewport of [{width:390,height:844},{width:809,height:840},{width:1366,height:768},{width:360,height:640}]){
    await page.setViewportSize(viewport);
    const action=dialog.getByRole('button',{name:'Review Asset & Location',exact:true});
    await expect(action).toBeVisible();
    await expect.poll(async()=>dialog.evaluate(el=>{
      const body=el.querySelector('.responsive-dialog-body') as HTMLElement;
      const content=el.querySelector('[data-testid="ai-machine-result"]') as HTMLElement;
      const buttons=Array.from(el.querySelectorAll('button')).filter(b=>b.textContent?.includes('Review Asset & Location'));
      if(!body||!content||buttons.length!==1)return false;
      const br=body.getBoundingClientRect(),ar=buttons[0].getBoundingClientRect(),dr=el.getBoundingClientRect();
      return body.scrollWidth<=body.clientWidth+3&&content.scrollWidth<=content.clientWidth+3&&ar.top>=br.bottom-2&&ar.bottom<=dr.bottom+1&&ar.right<=dr.right+1;
    })).toBe(true);
    await dialog.locator('.responsive-dialog-body').evaluate(el=>el.scrollTop=el.scrollHeight);
    await expect(result.getByText('What you can do now:',{exact:true})).toBeInViewport();
    await expect(action).toBeInViewport();
  }
  expect(imported).toMatchObject({assetTag:binding.machineCode,manufacturer:null,model:null,status:'standby',condition:'unknown'});
  const stored=await db.asset.findUniqueOrThrow({where:{id:imported.id}});
  expect(stored.acquisitionCondition).toBe('unknown');
  const retainedCondition=await request.put('/api/assets/'+imported.id,{headers,data:{acquisitionCondition:'unknown',description:'CI reviewed description'}});
  expect(retainedCondition.status(),await retainedCondition.text()).toBe(200);
  expect((await retainedCondition.json()).data.acquisitionCondition).toBe('unknown');
  const rows=await db.componentRegistry.findMany({where:{assetId:imported.id}});
  expect(rows).toHaveLength(4);
  const assembly=rows.find(r=>r.componentType==='assembly'&&r.name==='Drive')!;
  expect(rows.find(r=>r.componentType==='component'&&r.name==='Motor')).toMatchObject({parentId:assembly.id,lifecycleStatus:'uncommissioned'});
  const reviewerAssembly=rows.find(r=>r.name==='Reviewer cooling assembly')!;
  const reviewerFan=rows.find(r=>r.name==='Reviewer fan')!;
  expect(reviewerFan).toMatchObject({parentId:reviewerAssembly.id,lifecycleStatus:'uncommissioned'});
  expect(JSON.parse(reviewerFan.specification||'{}').aiDraft).toMatchObject({sourceRefs:[],draftOrigin:'reviewer_proposal'});
  expect(await db.inventoryItem.findFirst({where:{itemCode:binding.machineCode+'-A02-C01-P01'}})).toMatchObject({name:'Reviewer coupling',isActive:false,currentStock:0});
  const spare=await db.inventoryItem.findFirst({where:{itemCode:binding.machineCode+'-A01-C01-P01'}});
  expect(spare).toMatchObject({isActive:false,currentStock:0});
  const refs=await request.get('/api/assets/'+imported.id+'/engineering-sources',{headers});
  expect(refs.status(),await refs.text()).toBe(200);
  expect((await refs.json()).data.draftCandidates[0].url).toBe(research.candidates[0].url);
  expect((await request.post(endpoint,{headers,data:input})).status()).toBe(409);
 }finally{await db.$disconnect();}
});
