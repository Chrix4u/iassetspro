import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {getToken,lookupPlantId} from './helpers/api';
import {authenticateAs,switchUser} from './helpers/auth';

test('UAT: photo-only engineering acceptance, separate reviewer, evidence changes and revocation',async({request,page,context})=>{
  const isolated=process.env.CI==='true'&&!!process.env.DATABASE_URL?.includes('/repairs_uat?')&&process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
  if(process.env.CI==='true'&&!isolated)throw new Error('Requires isolated repairs database');
  test.skip(!isolated,'Synthetic photo and signoff must never enter a customer database');
  test.setTimeout(180_000);
  const [planner,engineerA,engineerB,viewer,otherPlant]=await Promise.all([
    getToken('planner'),getToken('engineer_a'),getToken('engineer_b'),getToken('plant_a_user'),getToken('plant_b_user'),
  ]);
  const plantId=await lookupPlantId(planner,'PLANT-A');
  const headers=(token:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plantId});
  const p=headers(planner),a=headers(engineerA),b=headers(engineerB);
  const stamp=randomUUID().slice(0,8),tag='CI-EVIDENCE-'+stamp,serial='CI-SERIAL-'+stamp;
  const categories=await request.get('/api/asset-categories',{headers:p});
  expect(categories.status()).toBe(200);
  const create=await request.post('/api/assets',{headers:p,data:{
    name:'CI synthetic photo review '+stamp,assetTag:tag,plantId,categoryId:(await categories.json()).data[0].id,
    manufacturer:'CI illustrative manufacturer',model:'CI model X',serialNumber:serial,
    acquisitionCondition:'new',status:'operational',criticality:'medium',
  }});
  expect(create.status(),await create.text()).toBe(201);
  const assetId=(await create.json()).data.id;
  const endpoint='/api/assets/'+assetId+'/engineering-evidence';
  const status=async(h=a)=>{
    const res=await request.get(endpoint,{headers:h});
    expect(res.status(),await res.text()).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    return (await res.json()).data;
  };
  expect((await request.get(endpoint)).status()).toBe(401);
  expect((await request.get(endpoint,{headers:headers(viewer)})).status()).toBe(403);
  expect((await request.get(endpoint,{headers:{Authorization:'Bearer '+otherPlant}})).status()).not.toBe(200);
  expect(await status()).toMatchObject({status:'none',options:[],history:[]});
  const code='CI-EVIDENCE-PART-'+stamp;
  const hierarchy=await request.post('/api/component-registry/bulk',{headers:a,data:{assetId,rows:[
    {componentCode:code,name:'Synthetic registered assembly',componentType:'assembly',criticality:'medium'},
  ]}});
  expect(hierarchy.status(),await hierarchy.text()).toBe(201);
  const list=await request.get('/api/component-registry?assetId='+assetId,{headers:a});
  const componentId=(await list.json()).data.find((x:{componentCode:string})=>x.componentCode===code)?.id;
  expect(componentId).toBeTruthy();
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOqvCwAAAABJRU5ErkJggg==','base64');
  const photoTitle='CI synthetic evidence front '+stamp;
  const upload=await request.post('/api/component-visuals/upload',{headers:a,multipart:{
    assetId,componentId,title:photoTitle,viewpoint:'front',
    file:{name:'ci-only.png',mimeType:'image/png',buffer:pixel},
  }});
  expect(upload.status(),await upload.text()).toBe(201);
  const photo=(await upload.json()).data;
  const markers=async(x:number)=>{
    const r=await request.patch('/api/component-visuals',{headers:a,data:{id:photo.id,hotspotData:[{componentId,x,y:0.5}]}});
    expect(r.status(),await r.text()).toBe(200);
  };
  await markers(0.25);
  expect((await status()).options).toEqual([expect.objectContaining({id:photo.id,route:'photo-2d'})]);
  const submission={action:'submit',expectedEventId:null,route:'photo-2d',evidenceIds:[photo.id],scopes:['identity','visuals'],
    reference:'CI synthetic transport evidence, not a genuine physical photo or actual witness',
    limitations:'No CAD; inaccessible sides and concealed geometry not accepted.'};
  expect((await request.post(endpoint,{headers:a,data:{...submission,evidenceIds:['not-this-machine']}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers:a,data:{...submission,route:'oem-cad'}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers:headers(viewer),data:submission})).status()).toBe(403);
  // Exercise the real guided onboarding form, including a user-initiated
  // search which must not include the installed serial or private evidence.
  await authenticateAs(context,'engineer_a');
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  await page.evaluate(id=>localStorage.setItem('user_plant_id',id),plantId);
  await page.goto('/#/asset-detail?id='+assetId);
  const panel=page.getByTestId('machine-engineering-evidence');
  await expect(panel).toBeVisible({timeout:30_000});
  await expect(panel.getByText('Not submitted',{exact:true})).toBeVisible();
  const search=panel.getByRole('link',{name:'Manufacturer documentation'});
  const href=await search.getAttribute('href');
  expect(decodeURIComponent(href||'')).toContain('CI illustrative manufacturer CI model X');
  expect(href).not.toContain(serial);
  await panel.getByRole('checkbox',{name:new RegExp(photoTitle)}).check();
  await panel.getByLabel('Source and witnessed record references').fill(submission.reference);
  await panel.getByLabel('Coverage and limitations').fill(submission.limitations);
  await panel.getByRole('button',{name:'Submit engineering evidence'}).click();
  await expect(panel.getByText('Awaiting independent review',{exact:true})).toBeVisible();
  const pending=await status();
  expect(pending.record.route).toBe('photo-2d');
  expect(pending.canReview).toBe(false);
  const approve={action:'approve',expectedEventId:pending.latestEventId,attested:true,note:'Synthetic CI independent review only; no real factory signoff.'};
  expect((await request.post(endpoint,{headers:a,data:approve})).status()).toBe(409);
  expect((await request.post(endpoint,{headers:b,data:{...approve,attested:false}})).status()).toBe(400);
  expect((await request.post(endpoint,{headers:b,data:{...approve,expectedEventId:'outdated'}})).status()).toBe(409);
  await switchUser(page,context,'engineer_b');
  await page.evaluate(id=>localStorage.setItem('user_plant_id',id),plantId);
  await page.goto('/#/asset-detail?id='+assetId);
  await expect(panel.getByText('Awaiting independent review',{exact:true})).toBeVisible();
  await panel.getByLabel('Review / revocation note').fill(approve.note);
  await panel.getByRole('checkbox',{name:/I independently witnessed/}).check();
  await panel.getByRole('button',{name:'Record independent approval'}).click();
  await expect(panel.getByText('Human attestation recorded',{exact:true})).toBeVisible();
  const approved=await status(b);
  expect(approved.record.reviewedBy).not.toBe(approved.record.submittedBy);
  expect(approved.history).toHaveLength(2);
  expect((await request.get('/api/assets/'+assetId+'/commissioning-readiness',{headers:p})).status()).toBe(200);
  // Alter a linked marker. The old record remains in history but cannot
  // continue to represent the changed evidence as currently approved.
  await markers(0.75);
  const stale=await status(b);
  expect(stale.status).toBe('stale');
  expect(stale.history).toHaveLength(2);
  const revoked=await request.post(endpoint,{headers:b,data:{
    action:'revoke',expectedEventId:stale.latestEventId,note:'Synthetic CI review superseded after marker correction.',
  }});
  expect(revoked.status(),await revoked.text()).toBe(200);
  const history=await status(b);
  expect(history.status).toBe('revoked');
  expect(history.history.map((x:{action:string})=>x.action)).toEqual(['revoke','approve','submit']);
  expect((await request.post(endpoint,{headers:b,data:approve})).status()).toBe(409);
});
