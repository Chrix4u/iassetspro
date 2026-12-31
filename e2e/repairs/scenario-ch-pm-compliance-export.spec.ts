import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { getToken, lookupPlantId } from './helpers/api';

test('PM compliance: authenticated scoped CSV and responsive report download', async ({ page, context, request }) => {
  test.skip(process.env.IASSETSPRO_DEPLOYMENT_PROFILE === 'repairs-pilot', 'PM unavailable in the isolated Repairs pilot');
  const token = await getToken('planner');
  const plantId = await lookupPlantId(token, 'PLANT-A');
  const params = new URLSearchParams({ plantId, windowDays: '30' });
  const endpoint = '/api/pm-assignments/compliance/portfolio?' + params;
  const headers = { Authorization: 'Bearer ' + token, 'x-plant-id': plantId };
  const report = await request.get(endpoint, { headers });
  expect(report.status()).toBe(200);
  const source = (await report.json()).data;
  expect(source.summary.maturedCycles).toBe(source.summary.completed + source.summary.openOverdue + source.summary.missed);
  const exportResponse = await request.get(endpoint + '&format=csv', { headers });
  expect(exportResponse.status()).toBe(200);
  expect(exportResponse.headers()['content-type']).toContain('text/csv');
  // The gateway strengthens the route's private/no-store header with additional
  // no-cache directives. Verify the required semantics, not one header spelling.
  const cacheControl = exportResponse.headers()['cache-control'];
  expect(cacheControl).toMatch(/(?:^|,)\s*no-store\s*(?:,|$)/i);
  expect(cacheControl).not.toMatch(/(?:^|,)\s*public\s*(?:,|$)/i);
  const csv = await exportResponse.text();
  expect(csv).toContain('"Summary","' + plantId + '"');
  expect(csv).toContain('"Work order status"');
  expect((await request.get(endpoint + '&format=csv')).status()).toBe(401);

  await context.addInitScript(({ token, plantId }) => {
    localStorage.setItem('eam_token', token);
    localStorage.setItem('user_plant_id', plantId);
  }, { token, plantId });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/pm-compliance');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Maintenance Compliance', exact: true })).toBeVisible({ timeout: 30000 });
  const button = page.getByRole('button', { name: 'Export full PM compliance evidence CSV' });
  await expect(button).toBeEnabled({ timeout: 30000 });
  const downloadPromise = page.waitForEvent('download');
  await button.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^iassetspro-pm-compliance-30d-.*\.csv$/);
  const path = await download.path();
  expect(path).toBeTruthy();
  expect(await readFile(path!, 'utf8')).toContain('"Summary","' + plantId + '"');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(button).toBeVisible();
  await expect.poll(async () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(3);
});
