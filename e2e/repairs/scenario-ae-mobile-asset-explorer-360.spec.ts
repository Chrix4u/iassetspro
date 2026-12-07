import { test, expect } from '@playwright/test';
import { authenticateAs } from './helpers/auth';
import { apiCallWithPlant, getToken, lookupAssetId, lookupPlantId } from './helpers/api';

/**
 * Phone-width regression for the asset explorer screenshots.
 * All writes are confined to the disposable CI Repairs UAT database.
 * This test never changes a live asset or PM schedule.
 */
test('UAT-mobile 360px: hierarchy actions align and diagram fits without an empty 560px tree', async ({ page, context }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 780 });

  const plannerToken = await getToken('planner');
  const sourceId = await lookupAssetId(plannerToken, 'UAT-PUMP-001');
  const plantId = await lookupPlantId(plannerToken, 'PLANT-A');
  const suffix = Date.now().toString().slice(-8)+'-'+info.retry;
  const source=await apiCallWithPlant(plannerToken,'GET','/api/assets/'+sourceId,plantId);
  expect(source.status).toBe(200);
  const machineName='UAT Mobile Explorer '+suffix;
  const created=await apiCallWithPlant(plannerToken,'POST','/api/assets',plantId,{
    name:machineName,assetTag:'UAT-MOBILE-'+suffix,categoryId:source.data.data.categoryId,plantId,
  });
  expect(created.status,JSON.stringify(created.data)).toBe(201);
  const assetId=created.data.data.id as string;
  expect(assetId).toBeTruthy();
  const assemblyCode = `UAT-MOB-ASM-${suffix}`;
  const partCode = `UAT-MOB-PRT-${suffix}`;
  const assemblyName = 'Mobile Regression Pump and Casing Assembly with Very Long Equipment Description';

  const response = await apiCallWithPlant(plannerToken, 'POST', '/api/component-registry/bulk', plantId, {
    assetId,
    rows: [
      {
        componentCode: assemblyCode,
        name: assemblyName,
        componentType: 'assembly',
        criticality: 'medium',
      },
      {
        componentCode: partCode,
        name: 'Mobile Regression Bearing',
        componentType: 'part',
        parentCode: assemblyCode,
        criticality: 'medium',
      },
    ],
  });
  expect(response.status).toBe(201);

  await authenticateAs(context, 'planner');
  await page.goto('/');
  await page.evaluate((id) => localStorage.setItem('user_plant_id', id), plantId);
  await page.goto(`/#/asset-detail?id=${encodeURIComponent(assetId)}`);
  await expect(page.getByRole('dialog').getByRole('heading',{name:machineName,exact:true})).toBeVisible({ timeout: 30_000 });

  await page.getByRole('tab', { name: /Components/i }).click();
  const commission = page.getByRole('button', { name: 'Commission', exact: true });
  const addItem = page.getByRole('button', { name: 'Add Item', exact: true });
  await expect(commission).toBeVisible({ timeout: 15_000 });
  await expect(addItem).toBeVisible();
  const commissionBox = await commission.boundingBox();
  const addBox = await addItem.boundingBox();
  expect(commissionBox).not.toBeNull();
  expect(addBox).not.toBeNull();
  expect(Math.abs(commissionBox!.y - addBox!.y), 'commission and add actions must share a row').toBeLessThan(3);
  expect(addBox!.x + addBox!.width, 'second action must fit the phone').toBeLessThanOrEqual(361);

  // The row menu must fit the phone, not create a multi-line action column.
  const row = page.getByTestId('asset-components-table').getByRole('row').filter({hasText: assemblyCode});
  const actions = row.getByRole('button', {name: `Actions for ${assemblyCode}`});
  await expect(actions).toBeVisible();
  await expect(row.getByRole('button')).toHaveCount(1);
  const actionBox = await actions.boundingBox();
  expect(actionBox!.x + actionBox!.width).toBeLessThanOrEqual(361);
  await actions.click();
  await expect(page.getByRole('menuitem', {name: 'Explore', exact: true})).toBeVisible();
  await expect(page.getByRole('menuitem', {name: 'Print Label', exact: true})).toBeVisible();
  await page.getByRole('menuitem', {name: 'Explore', exact: true}).click();
  await expect(page.getByRole('tab', {name: 'Visual Explorer', exact: true})).toHaveAttribute('aria-selected','true');
  const panels=page.getByRole('group',{name:'Explorer panels'});
  await panels.getByRole('button',{name:'Hierarchy',exact:true}).click();
  const hierarchyHeading = page.getByText('Machine hierarchy', { exact: true });
  await expect(hierarchyHeading).toBeVisible({ timeout: 20_000 });
  const hierarchyCard = hierarchyHeading.locator('xpath=../..');
  const hierarchyBox = await hierarchyCard.boundingBox();
  expect(hierarchyBox).not.toBeNull();
  expect(hierarchyBox!.height, 'short hierarchy must not reserve 560px blank space').toBeLessThan(430);

  await panels.getByRole('button',{name:'Drawing',exact:true}).click();
  // Diagram should fit its own viewport, not draw at its previous fixed 900px
  // width. The drill menu is below the schematic rather than covering nodes.
  await page.getByRole('tab', { name: 'Diagram', exact: true }).click();
  const schematic = page.getByRole('img', { name: 'Machine component engineering schematic' });
  await expect(schematic).toBeVisible();
  const schematicBox = await schematic.boundingBox();
  expect(schematicBox).not.toBeNull();
  expect(schematicBox!.x).toBeGreaterThanOrEqual(-1);
  expect(schematicBox!.x + schematicBox!.width).toBeLessThanOrEqual(361);
  expect(schematicBox!.width).toBeGreaterThan(245);

  const overlay = page.getByText('Drill into parts', { exact: true }).locator('xpath=../..');
  await expect(overlay).toBeVisible();
  const overlayBox = await overlay.boundingBox();
  expect(overlayBox).not.toBeNull();
  expect(overlayBox!.x).toBeGreaterThanOrEqual(-1);
  expect(overlayBox!.x + overlayBox!.width).toBeLessThanOrEqual(361);
  expect(overlayBox!.y).toBeGreaterThanOrEqual(schematicBox!.y + schematicBox!.height - 1);

  const viewport = page.getByTestId('machine-diagram-viewport');
  const viewportBox = await viewport.boundingBox();
  expect(viewportBox).not.toBeNull();
  expect(viewportBox!.height).toBeGreaterThanOrEqual(380);
  expect(viewportBox!.x).toBeGreaterThanOrEqual(-1);
  expect(viewportBox!.x + viewportBox!.width).toBeLessThanOrEqual(361);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(2);

  // Regress the exact screenshot defect: desktop's narrow middle pane must
  // retain the 3+4 mode grid, and drill controls must never cover the canvas.
  const modes = page.getByRole('tablist', { name: 'Visual explorer modes' });
  for (const width of [360, 833, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const tabs = modes.getByRole('tab');
    const requiredModes=['3D Model','Site Photo','Real 3D Scan','AI Realistic','Diagram','Engineering 2D','Exploded','Hierarchy 3D'];
    for(const name of requiredModes)await expect(modes.getByRole('tab',{name,exact:true})).toBeVisible();
    const sources=modes.getByRole('tab',{name:'Engineering sources & references',exact:true});
    const count=8+await sources.count();
    await expect(tabs).toHaveCount(count);
    const boxes = await Promise.all(Array.from({ length: count }, (_, i) => tabs.nth(i).boundingBox()));
    expect(boxes.every(Boolean)).toBe(true);
    const row1 = boxes[0]!.y;
    const row2 = boxes[3]!.y;
    for (const i of [0, 1, 2]) expect(Math.abs(boxes[i]!.y - row1)).toBeLessThan(2);
    for (const i of [3, 4, 5, 6]) expect(Math.abs(boxes[i]!.y - row2)).toBeLessThan(2);
    expect(row2).toBeGreaterThanOrEqual(row1 + boxes[0]!.height - 1);
    const row3=boxes[7]!.y;
    expect(row3).toBeGreaterThanOrEqual(row2+boxes[3]!.height-1);
    if(count===9)expect(Math.abs(boxes[8]!.y-row3)).toBeLessThan(2);
    const modeBox = (await modes.boundingBox())!;
    for (const box of boxes) {
      expect(box!.x).toBeGreaterThanOrEqual(modeBox.x - 1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(modeBox.x + modeBox.width + 1);
    }
    const canvasBox = (await viewport.boundingBox())!;
    expect(canvasBox.height).toBeGreaterThanOrEqual(380);
    const drillBox = (await page.getByTestId('machine-drill-panel').boundingBox())!;
    expect(drillBox.y).toBeGreaterThanOrEqual(canvasBox.y + canvasBox.height - 1);
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await modes.getByRole('tab',{name:'Hierarchy 3D',exact:true}).click();
  const hierarchyReference=page.getByTestId('hierarchy-reference-3d');
  await expect(hierarchyReference.getByText('Interactive hierarchy reference — not physical CAD')).toBeVisible();
  await hierarchyReference.getByRole('button',{name:new RegExp(partCode)}).click();
  await expect(hierarchyReference.getByRole('button',{name:new RegExp(partCode)})).toHaveAttribute('aria-pressed','true');
  await hierarchyReference.getByRole('button',{name:'Focus selected branch'}).click();
  await expect(hierarchyReference.getByText(/1 hierarchy nodes shown/)).toBeVisible();
  await hierarchyReference.getByRole('button',{name:'Entire machine'}).click();
  await expect(hierarchyReference.getByText(/2 hierarchy nodes shown/)).toBeVisible();
  await modes.getByRole('tab',{name:'Diagram',exact:true}).click();
  await page.getByText('Deep visual explorer',{exact:true}).locator('xpath=..').getByRole('button',{name:machineName,exact:true}).click();

  const longNode = schematic.locator(`g[role="button"][aria-label="Select ${assemblyName}"]`);
  await expect(longNode).toBeVisible();
  const nodeLines = await longNode.locator('text').allTextContents();
  expect(nodeLines.length).toBeGreaterThan(3);
  expect(nodeLines.join(' ')).toContain(assemblyName);
  expect(nodeLines.join(' ')).not.toContain('…');

  const controls = page.getByRole('group', { name: 'Diagram zoom controls' });
  await expect(controls).toBeVisible();
  await controls.getByRole('button', { name: 'Zoom in diagram' }).click();
  await expect(controls).toContainText('120%');
  await controls.getByRole('button', { name: 'Fit diagram to screen' }).click();
  await expect(controls).toContainText('100%');

  // Two-finger pinch gesture should change the diagram's own zoom, not the browser page.
  await viewport.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const fire = (type: string, id: number, x: number) => {
      node.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerType: 'touch', pointerId: id, button: 0,
        clientX: box.left + x, clientY: box.top + 160,
      }));
    };
    fire('pointerdown', 1, 80);
    fire('pointerdown', 2, 180);
    fire('pointermove', 2, 220);
    fire('pointerup', 2, 220);
    fire('pointerup', 1, 80);
  });
  await expect(controls).toContainText('140%');
  await controls.getByRole('button', { name: 'Fit diagram to screen' }).click();
  await expect(controls).toContainText('100%');

  await longNode.click();
  await expect(schematic.locator('g[aria-label="Select Mobile Regression Bearing"]')).toBeVisible();
  await expect(longNode).toHaveCount(0);
  const breadcrumb = page.getByText('Deep visual explorer', { exact: true })
    .locator('xpath=..').getByRole('button', { name: assemblyName, exact: true });
  await expect(breadcrumb).toBeVisible();
  const breadcrumbBox = await breadcrumb.boundingBox();
  expect(breadcrumbBox).not.toBeNull();
  expect(breadcrumbBox!.x).toBeGreaterThanOrEqual(-1);
  expect(breadcrumbBox!.x + breadcrumbBox!.width).toBeLessThanOrEqual(361);
});
