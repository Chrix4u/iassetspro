import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';
import { createAdapter } from '../src/lib/create-postgres-adapter';
import { OPERATIONAL_INTEGRITY_SQL } from '../src/lib/operational-integrity-query';

test('isolated historical integrity audit returns aggregate counts only',async()=>{
  if(process.env.CI!=='true'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000'||
    !process.env.DATABASE_URL?.includes('/platform_e2e?schema=public')){
    throw new Error('Historical audit verification requires disposable platform CI');
  }
  const sql=await readFile('scripts/audit-operational-integrity.sql','utf8');
  expect(OPERATIONAL_INTEGRITY_SQL).toBe(sql);
  const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
  try{
    const rows=await db.$transaction(async tx=>{
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return tx.$queryRawUnsafe<Array<{check_name:string;flagged:bigint}>>(sql);
    });
    expect(rows).toHaveLength(13);
    expect(new Set(rows.map(r=>r.check_name)).size).toBe(13);
    expect(rows.every(r=>typeof r.flagged==='bigint'&&Number(r.flagged)>=0)).toBe(true);
    expect(rows.every(r=>Object.keys(r).sort().join(',')==='check_name,flagged')).toBe(true);
  }finally{await db.$disconnect();}
});

test('authorized all-plant integrity report and actual paginated audit entries render correctly',async({request,page,context},info)=>{
  if(process.env.CI!=='true'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000'||
    !process.env.DATABASE_URL?.includes('/platform_e2e?schema=public'))throw new Error('Requires isolated platform CI');
  test.setTimeout(90000);
  const login=await request.post('/api/auth/login',{data:{username:'admin',password:'admin123'}});
  expect(login.status()).toBe(200);
  const user=(await login.json()).data;
  const headers={Authorization:'Bearer '+user.token};
  const operator=await request.post('/api/auth/login',{data:{username:'operator1',password:'password123'}});
  expect(operator.status()).toBe(200);
  const endpoint='/api/audit-logs/operational-integrity';
  expect([401,403]).toContain((await request.get(endpoint)).status());
  expect((await request.get(endpoint,{headers:{Authorization:'Bearer '+(await operator.json()).data.token}})).status()).toBe(403);
  expect((await request.get(endpoint,{headers:{...headers,'X-Plant-ID':'scoped-fixture'}})).status()).toBe(403);
  const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
  const marker='audit-fixture-'+Date.now();
  try{
    const entry=await db.auditLog.create({data:{userId:user.user.id,action:'create',entityType:'asset',entityId:marker,newValues:JSON.stringify({fixture:marker})}});
    const report=await request.get(endpoint,{headers});
    expect(report.status(),await report.text()).toBe(200);
    expect(report.headers()['cache-control']).toContain('no-store');
    const data=(await report.json()).data;
    expect(data.scope).toBe('all_plants');expect(data.checks).toHaveLength(13);
    expect(data.checks.every((row:Record<string,unknown>)=>Object.keys(row).sort().join(',')==='flagged,key')).toBe(true);
    const logs=await request.get('/api/audit-logs?entityId='+marker,{headers});
    expect((await logs.json()).data.logs[0].id).toBe(entry.id);
    await context.addInitScript(token=>localStorage.setItem('eam_token',token),user.token);
    await page.setViewportSize({width:1440,height:900});
    await page.goto('/#/settings-audit');
    const panel=page.getByTestId('operational-integrity-panel');
    await expect(panel.getByText('Not checked in this session.')).toBeVisible({timeout:30000});
    await expect(page.getByText(/Showing [1-9]\d* of \d+ audit records/)).toBeVisible();
    await panel.getByRole('button',{name:'Run all-plant integrity audit'}).click();
    await expect(panel.getByRole('status')).toContainText('13 checks completed',{timeout:15000});
    await expect(panel.getByText('component twin asset mismatch',{exact:true})).toBeVisible();
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:900});
      await expect.poll(()=>panel.evaluate(el=>Math.max(el.scrollWidth-el.clientWidth,document.documentElement.scrollWidth-window.innerWidth))).toBeLessThanOrEqual(3);
      await panel.screenshot({path:info.outputPath('integrity-report-'+width+'.png'),animations:'disabled'});
    }
  }finally{await db.$disconnect();}
});
