import {test,expect} from '@playwright/test';
import {signIn,openPage,VIEWER} from './helpers/strict-platform';

test('industrial AI profiles are independently configurable, quota-bounded and credential-safe',async({page,request})=>{
 const admin=await signIn(page,request);
 const endpoint='/api/ai/config/specialists';
 expect((await request.get(endpoint)).status()).toBe(401);
 expect((await request.get('/api/ai/config/debug')).status()).toBe(401);
 expect((await request.patch('/api/ai/config')).status()).toBe(401);
 const denied=await request.post('/api/auth/login',{data:VIEWER});
 expect(denied.status()).toBe(200);
 const viewer={Authorization:'Bearer '+(await denied.json()).data.token};
 expect((await request.get(endpoint,{headers:viewer})).status()).toBe(403);
 expect((await request.post(endpoint,{headers:viewer,data:{action:'save'}})).status()).toBe(403);
 expect((await request.post('/api/ai/config/test-image',{headers:viewer,data:{}})).status()).toBe(403);
 const beforeResponse=await request.get(endpoint,{headers:admin});
 expect(beforeResponse.status(),await beforeResponse.text()).toBe(200);
 const before=(await beforeResponse.json()).data;
 expect(beforeResponse.headers()['cache-control']).toContain('no-store');
 expect(Object.values(before.credentials).every(x=>typeof x==='boolean')).toBe(true);
 expect(JSON.stringify(before)).not.toContain('llmApiKey');
 const originalLegacy=await request.get('/api/ai/config',{headers:admin});
 expect(originalLegacy.status()).toBe(200);
 const legacy=(await originalLegacy.json()).data;
 try{
  await openPage(page,'ai-config','AI Configuration');
  const workspace=page.getByTestId('industrial-ai-specialist-profiles');
  await expect(workspace).toBeVisible();
  await expect(workspace.getByRole('button',{name:'Stage advanced Gemini configuration'})).toBeVisible();
  await workspace.getByRole('button',{name:'Stage advanced Gemini configuration'}).click();
  await expect(workspace.getByRole('alert').filter({hasText:'No supported account-listed text candidate'})).toBeVisible();
  await expect(workspace.locator('#ai-provider-image')).toHaveText(before.profiles.image.provider);
  await expect(workspace.getByRole('button',{name:'Save specialist configuration'})).toBeDisabled();
  // Staging must not activate a provider or change persistent data.
  expect((await (await request.get(endpoint,{headers:admin})).json()).data.profiles).toEqual(before.profiles);
  await workspace.getByRole('button',{name:'Reload',exact:true}).click();
  await expect(workspace.locator('#ai-provider-vision')).toHaveText(before.profiles.vision.provider);
  await workspace.locator('#ai-provider-vision').click();
  await page.getByRole('option',{name:'gemini',exact:true}).click();
  await workspace.locator('#ai-model-vision').fill('gemini-3.1-pro-preview');
  await workspace.locator('#ai-daily-vision').fill('4');
  await workspace.locator('#ai-monthly-vision').fill('40');
  const saveResponse=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST');
  await workspace.getByRole('button',{name:'Save specialist configuration'}).click();
  const confirmDialog=page.getByRole('alertdialog',{name:'Save AI specialist configuration?'});
  await expect(confirmDialog).toBeVisible();
  await expect(confirmDialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
  await confirmDialog.getByRole('button',{name:'Save configuration',exact:true}).click();
  const saved=await saveResponse;
  expect(saved.status(),await saved.text()).toBe(200);
  const after=(await saved.json()).data;
  expect(after.profiles.vision).toEqual({provider:'gemini',model:'gemini-3.1-pro-preview',dailyLimit:4,monthlyLimit:40});
  expect(after.profiles.intelligence).toEqual(before.profiles.intelligence);
  expect(after.profiles.image).toEqual(before.profiles.image);
  const legacyAfter=(await (await request.get('/api/ai/config',{headers:admin})).json()).data;
  expect(legacyAfter.provider).toBe(legacy.provider);expect(legacyAfter.llmModel).toBe(legacy.llmModel);
  expect((await request.post(endpoint,{headers:admin,data:{action:'save',revision:before.revision,profiles:before.profiles}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers:admin,data:{action:'test',capability:'vision',confirmUsage:false}})).status()).toBe(400);
  await page.setViewportSize({width:390,height:844});
  await page.reload();
  await expect(workspace.locator('#ai-model-vision')).toHaveValue('gemini-3.1-pro-preview');
  expect(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
  // No live AI call is made in the test, including provider connection tests.
 }finally{
  const current=(await (await request.get(endpoint,{headers:admin})).json()).data;
  expect((await request.post(endpoint,{headers:admin,data:{action:'save',revision:current.revision,profiles:before.profiles}})).status()).toBe(200);
 }
});

test('provider credential entry is write-only and free-tier preset uses the discovered account catalogue',async({page,request})=>{
 const admin=await signIn(page,request);
 const endpoint='/api/ai/config/credentials';
 const specialist='/api/ai/config/specialists';
 const fixture=process.env.IASSETSPRO_AI_CREDENTIAL_ROOT;
 // Never put a synthetic credential into a non-CI or production vault.
 expect(process.env.CI).toBe('true');
 expect(fixture).toBe(process.env.RUNNER_TEMP+'/iassetspro-credential-e2e/vault');
 expect(process.env.IASSETSPRO_AI_CREDENTIAL_MASTER_FILE).toBe(process.env.RUNNER_TEMP+'/iassetspro-credential-e2e/master/key');
 expect((await request.get(endpoint)).status()).toBe(401);
 const viewerLogin=await request.post('/api/auth/login',{data:VIEWER});
 expect(viewerLogin.status()).toBe(200);
 const viewer={Authorization:'Bearer '+(await viewerLogin.json()).data.token};
 expect((await request.get(endpoint,{headers:viewer})).status()).toBe(403);
 expect((await request.post(endpoint,{headers:viewer,data:{action:'save'}})).status()).toBe(403);
 const beforeResponse=await request.get(endpoint,{headers:admin});
 expect(beforeResponse.status(),await beforeResponse.text()).toBe(200);
 const before=(await beforeResponse.json()).data;
 expect(before.ready).toBe(true);
 expect(beforeResponse.headers()['cache-control']).toContain('no-store');
 const gemini=before.providers.find((x:{provider:string})=>x.provider==='gemini');
 expect(['missing','vault']).toContain(gemini.source);
 const original=(await (await request.get(specialist,{headers:admin})).json()).data;
 const legacy=(await (await request.get('/api/ai/config',{headers:admin})).json()).data;
 const key='synthetic-ci-fixture-only-never-valid-google-api-key';
 const saveData={action:'save',provider:'gemini',key,confirm:true,expectedSource:gemini.source,expectedUpdatedAt:gemini.updatedAt};
 expect((await request.post(endpoint,{headers:admin,data:{...saveData,confirm:false}})).status()).toBe(400);
 await openPage(page,'ai-config','AI Configuration');
 const panel=page.getByTestId('provider-credentials-panel');
 await expect(panel.getByLabel('New API key')).toBeEnabled();
 await expect(panel.getByLabel('New API key')).toHaveAttribute('type','password');
 await panel.getByLabel('New API key').fill(key);
 const trigger=panel.getByRole('button',{name:'Save provider key',exact:true});
 await trigger.click();
 const confirmation=page.getByRole('alertdialog',{name:'Save provider key?'});
 await expect(confirmation).toBeVisible();
 await expect(confirmation.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(confirmation).toHaveCount(0);
 await expect(trigger).toBeFocused();
 expect((await (await request.get(endpoint,{headers:admin})).json()).data.providers).toEqual(before.providers);
 await page.setViewportSize({width:390,height:844});
 const saveResponse=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST');
 await trigger.click();
 await expect(confirmation).toBeVisible();
 await expect(confirmation.getByRole('button',{name:'Save key',exact:true})).toBeInViewport();
 expect(await confirmation.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
 await confirmation.getByRole('button',{name:'Save key',exact:true}).click();
 const saved=await saveResponse;
 expect(saved.status(),await saved.text()).toBe(200);
 expect(await saved.text()).not.toContain(key);
 await expect(panel.getByLabel('New API key')).toHaveValue('');
 await expect(panel.getByText('Google Gemini: Configured',{exact:true})).toBeVisible();
 await expect(panel.getByRole('status')).toContainText('API key saved successfully');
 await expect(panel.getByText(/Last saved:/)).toBeVisible();
 const latest=await request.get(endpoint,{headers:admin});
 const latestText=await latest.text();
 expect(latestText).not.toContain(key);
 const status=JSON.parse(latestText).data.providers.find((x:{provider:string})=>x.provider==='gemini');
 expect(status).toMatchObject({source:'vault',configured:true});
 expect(status.updatedAt).toBeTruthy();
 expect((await request.post(endpoint,{headers:admin,data:saveData})).status()).toBe(409);
 const {readFile,stat}=await import('node:fs/promises');
 const stored=fixture+'/gemini.json';
 expect(await readFile(stored,'utf8')).not.toContain(key);
 expect((await stat(stored)).mode&0o777).toBe(0o600);
 // Simulate the account catalogue only in the browser. No external provider
 // connection, billable request or actual Gemini entitlement is asserted.
 let rejectDiscovery=true;
 await page.route('**/api/ai/config/credentials',async route=>{
  if(route.request().method()==='POST'&&route.request().postDataJSON().action==='models'){
   if(rejectDiscovery)return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({success:false,error:'Gemini credential is configured, but Google rejected model discovery.'})});
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:{models:[{id:'gemini-2.5-flash-lite',name:'Older Flash Lite fixture'},{id:'gemini-3.5-flash-lite',name:'Current Flash Lite fixture'},{id:'gemini-3-pro-image',name:'Paid image fixture'}],partial:false,note:'Synthetic model catalogue — no external request'}})});
  }
  return route.continue();
 });
 await panel.getByRole('button',{name:'Check Gemini key & list models'}).click();
 await expect(panel.getByRole('alert')).toContainText('Google rejected model discovery');
 await expect(panel.getByText(/Last saved:/)).toBeVisible();
 rejectDiscovery=false;
 await panel.getByRole('button',{name:'Check Gemini key & list models'}).click();
 await expect(panel.getByText('Current Flash Lite fixture · gemini-3.5-flash-lite',{exact:true})).toBeVisible();
 await expect(panel.getByRole('status')).toContainText('Gemini connection verified');
 const workspace=page.getByTestId('industrial-ai-specialist-profiles');
 await workspace.getByRole('button',{name:'Stage advanced Gemini configuration'}).click();
 const advanced=page.getByRole('alertdialog',{name:'Stage advanced Gemini configuration?'});
 await expect(advanced).toBeVisible();await advanced.getByRole('button',{name:'Cancel',exact:true}).click();
 expect((await (await request.get(specialist,{headers:admin})).json()).data.profiles).toEqual(original.profiles);
 await workspace.getByRole('button',{name:'Stage advanced Gemini configuration'}).click();
 await advanced.getByRole('button',{name:'Stage advanced choices'}).click();
 await expect(workspace.locator('#ai-model-image')).toHaveValue('gemini-3-pro-image');
 await expect(workspace.locator('#ai-provider-economyImage')).toHaveText('disabled');
 await expect(workspace.locator('#ai-provider-fallback')).toHaveText('disabled');
 await workspace.getByRole('button',{name:'Stage free-tier Gemini setup'}).click();
 for(const cap of ['intelligence','vision','documents']){
  await expect(workspace.locator('#ai-model-'+cap)).toHaveValue('gemini-3.5-flash-lite');
  await expect(workspace.locator('#ai-daily-'+cap)).toHaveValue('20');
 }
 for(const cap of ['research','image','economyImage','fallback']){
  await expect(workspace.locator('#ai-provider-'+cap)).toHaveText('disabled');
 }
 // Staging and key storage do not alter any saved model routes.
 expect((await (await request.get(specialist,{headers:admin})).json()).data.profiles).toEqual(original.profiles);
 const legacyAfter=(await (await request.get('/api/ai/config',{headers:admin})).json()).data;
 expect(legacyAfter.provider).toBe(legacy.provider);
 expect(legacyAfter.llmModel).toBe(legacy.llmModel);
 await page.setViewportSize({width:390,height:844});
 expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
});
