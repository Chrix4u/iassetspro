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
  await expect(workspace.getByRole('button',{name:'Stage recommended Gemini configuration'})).toBeVisible();
  await workspace.getByRole('button',{name:'Stage recommended Gemini configuration'}).click();
  await expect(workspace.locator('#ai-model-image')).toHaveValue('gemini-3-pro-image');
  await expect(workspace.locator('#ai-model-economyImage')).toHaveValue('gemini-nano-banana-2.1');
  // Staging must not activate a provider or change persistent data.
  expect((await (await request.get(endpoint,{headers:admin})).json()).data.profiles).toEqual(before.profiles);
  await workspace.getByRole('button',{name:'Reload',exact:true}).click();
  await expect(workspace.locator('#ai-provider-vision')).toHaveText(before.profiles.vision.provider);
  await workspace.locator('#ai-provider-vision').click();
  await page.getByRole('option',{name:'gemini',exact:true}).click();
  await workspace.locator('#ai-model-vision').fill('gemini-3.1-pro-preview');
  await workspace.locator('#ai-daily-vision').fill('4');
  await workspace.locator('#ai-monthly-vision').fill('40');
  page.once('dialog',dialog=>dialog.accept());
  const saveResponse=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST');
  await workspace.getByRole('button',{name:'Save specialist configuration'}).click();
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
