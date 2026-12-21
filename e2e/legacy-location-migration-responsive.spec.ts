import { test, expect } from '@playwright/test';

test('legacy location preview keeps confirmation and actions reachable on short mobile viewports', async ({ page, context, request }) => {
  test.skip(process.env.CI !== 'true'
    || !process.env.DATABASE_URL?.includes('/platform_e2e?schema=public')
    || process.env.PLAYWRIGHT_BASE_URL !== 'http://127.0.0.1:3000', 'Isolated seeded platform CI only');
  test.setTimeout(90_000);

  const login = await request.post('/api/auth/login', { data: { username: 'admin', password: 'admin123' } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).data.token as string;
  await context.addInitScript(value => localStorage.setItem('eam_token', value), token);
  let importRequests = 0;
  await page.route('**/api/admin/functional-location-migration/import', async route => {
    importRequests++;
    await route.abort();
  });
  await page.route('**/api/hierarchy-systems', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({ json: { success: true, data: [{
      id: 'fixture-hierarchy', name: 'Fixture hierarchy', code: 'FIXTURE', codeMode: 'generated',
      isPrimary: true, purpose: 'custom', allowCodeOverride: false,
      levels: [{ id: 'fixture-level', label: 'Department', order: 1, isRequired: true, allowAssetAssignment: true }],
    }] } });
  });
  await page.route('**/api/functional-locations?hierarchySystemId=fixture-hierarchy&status=active', route =>
    route.fulfill({ json: { success: true, data: [] } }));
  await page.route('**/api/company-profile', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    await route.fulfill({ json: { success: true, data: { id: 'fixture', companyName: 'Test Company' } } });
  });
  await page.route('**/api/admin/functional-location-migration/preview', async route => {
    const { hierarchySystemId } = route.request().postDataJSON();
    await route.fulfill({ json: { success: true, data: {
      hierarchySystemId, mapping: {}, previewFingerprint: 'a'.repeat(64), safeToImport: false,
      systemBlockers: ['No assets are ready for import.'],
      summary: { totalAssets: 12, readyAssets: 0, blockedAssets: 12, alreadyAssignedAssets: 0, proposedNodes: 0 },
      database: { nodesToCreate: 0, nodesToReuse: 0, conflictingNodes: [] },
      rows: Array.from({ length: 12 }, (_, n) => ({
        assetId: 'asset-' + n, assetTag: 'TAG-' + n, assetName: 'Synthetic asset ' + (n + 1),
        status: 'blocked', blockers: ['Missing legacy department'], targetLocationCode: null,
      })),
    } } });
  });

  await page.setViewportSize({ width: 360, height: 690 });
  await page.goto('/#/assets-hierarchy');
  await expect(page.getByRole('heading', { name: 'Asset & Location Hierarchy', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Migrate legacy locations', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Migrate legacy locations' });
  const scrollBody = dialog.getByRole('region', { name: 'Migration preview and confirmation' });
  const input = dialog.getByLabel('Type IMPORT READY LEGACY LOCATIONS', { exact: true });
  const cancel = dialog.getByRole('button', { name: 'Cancel', exact: true });
  const importButton = dialog.getByRole('button', { name: 'Import ready legacy locations', exact: true });
  await expect(dialog.getByText('Synthetic asset 12', { exact: true })).toBeAttached();
  await expect(importButton).toBeDisabled();

  for (const viewport of [{ width: 360, height: 690 }, { width: 320, height: 300 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    // Scroll the actual preview after each resize. The keyboard/viewport and
    // Radix animation can settle after the first Playwright scroll attempt.
    await expect.poll(async () => dialog.evaluate(node => {
      const win = window.visualViewport;
      const body = node.querySelector<HTMLElement>('[role=region]');
      const field = body?.querySelector('input[placeholder="IMPORT READY LEGACY LOCATIONS"]');
      const footer = node.querySelector('[data-slot=dialog-footer]');
      if (body) body.scrollTop = body.scrollHeight;
      const rect = node.getBoundingClientRect();
      const bodyRect = body?.getBoundingClientRect();
      const fieldRect = field?.getBoundingClientRect();
      const footerRect = footer?.getBoundingClientRect();
      if (!bodyRect || !fieldRect || !footerRect) return false;
      const height = win?.height ?? window.innerHeight;
      const offset = win?.offsetTop ?? 0;
      return rect.left >= 0 && rect.right <= window.innerWidth + 1
        && rect.top >= offset - 1 && rect.bottom <= offset + height + 1
        && bodyRect.height > 0 && node.scrollWidth <= node.clientWidth + 1
        && fieldRect.top >= bodyRect.top - 1 && fieldRect.bottom <= bodyRect.bottom + 1
        && footerRect.top >= bodyRect.bottom - 1 && footerRect.bottom <= rect.bottom + 1;
    }), { message: 'Preview can scroll to confirmation without clipping the footer at ' + viewport.width + '×' + viewport.height }).toBe(true);
    await expect(scrollBody).toBeVisible();
    await expect(cancel).toBeInViewport();
    await expect(importButton).toBeInViewport();
  }

  // A typed confirmation can never override a blocked/no-ready preview.
  await input.fill('IMPORT READY LEGACY LOCATIONS');
  await expect(importButton).toBeDisabled();
  await cancel.click();
  await expect(dialog).not.toBeVisible();
  expect(importRequests).toBe(0);
});
