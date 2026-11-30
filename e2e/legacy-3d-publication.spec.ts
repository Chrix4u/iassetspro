import {test,expect} from '@playwright/test';
test('retired automatic 3D publication cannot trigger provider requests or overwrite CAD',async({request})=>{
 if(process.env.CI!=='true'||!process.env.DATABASE_URL?.includes('/platform_e2e?schema=public')||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000')throw Error('Requires isolated platform CI');
 const login=await request.post('/api/auth/login',{data:{username:'admin',password:'admin123'}});
 expect(login.status()).toBe(200);
 const headers={Authorization:'Bearer '+(await login.json()).data.token};
 for(const path of ['/api/ai/generate-3d','/api/ai/generate-3d-procedural']){
  expect((await request.post(path,{data:{}})).status()).toBe(401);
  const retired=await request.post(path,{headers,data:{machineName:'CI synthetic',assetId:'nonexistent',provider3d:'meshy'}});
  expect(retired.status()).toBe(410);
  expect((await retired.json()).code).toBe('LEGACY_3D_PUBLICATION_RETIRED');
 }
 const status='/api/ai/generate-3d/status?taskId=synthetic&assetId=synthetic&provider3d=meshy';
 expect((await request.get(status)).status()).toBe(401);
 const retired=await request.get(status,{headers});expect(retired.status()).toBe(410);
 expect((await retired.json()).code).toBe('LEGACY_3D_PUBLICATION_RETIRED');
});
