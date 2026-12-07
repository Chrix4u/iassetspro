import { test, expect } from '@playwright/test';
import { authenticateAs } from './helpers/auth';
import { apiCall, apiCallWithPlant, getToken, lookupAssetId, lookupPlantId } from './helpers/api';

test.describe.serial('Frontend hierarchy commissioning + component PM', () => {
  test('planner commissions assembly/part in UI, creates a direct PM assignment, and preserves legacy schedule compatibility', async ({ page, context }) => {
    test.setTimeout(180_000);
    const plannerToken = await getToken('planner');
    const assetId = await lookupAssetId(plannerToken, 'UAT-PUMP-001');
    const plantId = await lookupPlantId(plannerToken, 'PLANT-A');
    const suffix = Date.now().toString().slice(-7);
    const assemblyCode = `UAT-FE-ASM-${suffix}`;
    const partCode = `UAT-FE-PRT-${suffix}`;
    const assemblyPmTitle = `UAT Frontend Assembly PM ${suffix}`;
    const partPmTitle = `UAT Frontend Part PM ${suffix}`;
    const directTaskDescription = `Inspect frontend test bearing ${suffix}`;
    const templateTitle = `UAT Frontend Bearing 500h Service ${suffix}`;
    const cycleA = `UAT-FE-CYCLE-A-${suffix}`;
    const cycleB = `UAT-FE-CYCLE-B-${suffix}`;

    const cycleAttempt = await apiCall(plannerToken, 'POST', '/api/component-registry/bulk', {
      assetId,
      rows: [
        { componentCode: cycleA, name: 'Cycle A', componentType: 'component', parentCode: cycleB, criticality: 'medium' },
        { componentCode: cycleB, name: 'Cycle B', componentType: 'component', parentCode: cycleA, criticality: 'medium' },
      ],
    });
    expect(cycleAttempt.status).toBe(400);
    expect(String(cycleAttempt.data.error || '')).toMatch(/circular|unresolved/i);

    for (const code of [cycleA, cycleB]) {
      const state = await apiCall(plannerToken, 'GET', `/api/component-registry?assetId=${encodeURIComponent(assetId)}&search=${encodeURIComponent(code)}&limit=10`);
      expect(state.status).toBe(200);
      expect((state.data.data as any[]).some((item) => item.componentCode === code)).toBe(false);
    }

    await authenticateAs(context, 'planner');
    await page.goto('/');
    await page.evaluate((selectedPlantId) => localStorage.setItem('user_plant_id', selectedPlantId), plantId);
    await page.goto(`/#/asset-detail?id=${encodeURIComponent(assetId)}`);
    await expect(page.getByText('UAT Test Pump').first()).toBeVisible({ timeout: 20_000 });

    await page.getByRole('tab', { name: /Components/i }).click();
    const commissionButton = page.getByRole('button', { name: /Commission Hierarchy/i }).first();
    await expect(commissionButton).toBeVisible({ timeout: 15_000 });
    await commissionButton.click();

    await expect(page.getByText('Bulk Hierarchy Commissioning')).toBeVisible();
    const hierarchyText = [
      'componentCode,name,componentType,parentCode,criticality,manufacturer,modelNumber,description',
      `${assemblyCode},Frontend Test Drive Assembly,assembly,,high,,,Browser-created UAT assembly`,
      `${partCode},Frontend Test Bearing,part,${assemblyCode},high,SKF,6205-2RS,Browser-created UAT part`,
    ].join('\n');
    await page.locator('textarea').first().fill(hierarchyText);
    await expect(page.getByText('Ready to import')).toBeVisible();
    await page.getByRole('button', { name: /Import 2 Nodes/i }).click();
    await expect(page.getByText('Bulk Hierarchy Commissioning')).toBeHidden({ timeout: 20_000 });

    await expect(page.getByText(assemblyCode, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(partCode, { exact: false }).first()).toBeVisible({ timeout: 20_000 });

    const assemblyState = await apiCall(plannerToken, 'GET', `/api/component-registry?assetId=${encodeURIComponent(assetId)}&search=${encodeURIComponent(assemblyCode)}&limit=10`);
    const partState = await apiCall(plannerToken, 'GET', `/api/component-registry?assetId=${encodeURIComponent(assetId)}&search=${encodeURIComponent(partCode)}&limit=10`);
    expect(assemblyState.status).toBe(200);
    expect(partState.status).toBe(200);
    const assembly = (assemblyState.data.data as any[]).find((item) => item.componentCode === assemblyCode);
    const part = (partState.data.data as any[]).find((item) => item.componentCode === partCode);
    expect(assembly?.id).toBeTruthy();
    expect(part?.id).toBeTruthy();
    expect(part?.parentId).toBe(assembly.id);

    // Desktop actions remain compact, and the menu is usable via keyboard.
    const componentRow = page.getByTestId('asset-components-table').getByRole('row').filter({hasText: partCode});
    const componentActions = componentRow.getByRole('button', {name: `Actions for ${partCode}`});
    await expect(componentRow.getByRole('button')).toHaveCount(1);
    await componentActions.focus();
    await componentActions.press('Enter');
    await expect(page.getByRole('menuitem', {name:'Print Label',exact:true})).toBeVisible();
    await expect(page.getByRole('menuitem', {name:'Parameters',exact:true})).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();

    // This browser scenario must be self-contained. The historical RP-01 PM
    // commissioning migrations intentionally run only in the named staging DB,
    // while CI uses an isolated repairs_uat database. Create the template through
    // the same authenticated APIs a planner uses instead of depending on staging seed data.
    const templateCreate = await apiCallWithPlant(plannerToken, 'POST', '/api/pm-templates', plantId, {
      title: templateTitle,
      description: 'Browser-created six-step bearing service template for PM schedule linkage UAT.',
      type: 'preventive',
      category: 'mechanical',
      estimatedDuration: 1,
      priority: 'high',
    });
    expect(templateCreate.status).toBe(201);
    expect(templateCreate.data.success).toBe(true);
    const templateId = String(templateCreate.data.data?.id || '');
    expect(templateId).toBeTruthy();

    const templateTaskDescriptions = [
      directTaskDescription,
      `Measure frontend bearing temperature and vibration ${suffix}`,
      `Check frontend shaft runout and alignment ${suffix}`,
      `Lubricate frontend bearing to specification ${suffix}`,
      `Verify frontend fastener torque ${suffix}`,
      `Record frontend readings and recommendations ${suffix}`,
    ];
    const taskCreate = await apiCallWithPlant(
      plannerToken,
      'POST',
      `/api/pm-templates/${encodeURIComponent(templateId)}/tasks`,
      plantId,
      { newTasks: templateTaskDescriptions.map((description) => ({ description, taskType: 'mechanical' })) },
    );
    expect(taskCreate.status).toBe(201);
    expect(taskCreate.data.success).toBe(true);

    const templateState = await apiCallWithPlant(plannerToken, 'GET', '/api/pm-templates?active=true', plantId);
    expect(templateState.status).toBe(200);
    const seededTemplate = (templateState.data.data as any[]).find((item) => item.id === templateId);
    expect(seededTemplate?.title).toBe(templateTitle);
    expect(seededTemplate?._count?.tasks).toBe(6);

    const expandPmMachine = async () => {
      const machineAccordion = page.getByTestId('pm-machine-accordion');
      await expect(machineAccordion).toBeVisible({ timeout: 20_000 });
      const machineTrigger = machineAccordion.getByRole('button').filter({ hasText: 'UAT-PUMP-001' }).first();
      await expect(machineTrigger).toBeVisible({ timeout: 20_000 });
      if (await machineTrigger.getAttribute('aria-expanded') !== 'true') await machineTrigger.click();
    };

    // Keep browser coverage on the canonical direct-assignment authoring path:
    // machine search, exact hierarchy selection and Task Library reuse.
    const createDirectPmAssignmentViaUi = async (
      taskDescription: string,
      targetCode: string,
      expandParentCode?: string,
    ) => {
      await page.goto('/#/pm-schedules');
      await expect(page.getByRole('main').getByRole('heading', { name: 'PM Schedules', exact: true })).toBeVisible({ timeout: 20_000 });
      await page.getByRole('button', { name: /Add PM Schedule/i }).click();
      const assignmentHeading = page.getByRole('heading', { name: 'New PM Assignment', exact: true });
      await expect(assignmentHeading).toBeVisible({ timeout: 10_000 });
      const assignmentDialog = page.getByRole('dialog').filter({ has: assignmentHeading });

      const assetCombobox = assignmentDialog.getByRole('combobox', { name: 'Select machine / asset' });
      await expect(assetCombobox).toBeEnabled({ timeout: 10_000 });
      await assetCombobox.click();
      const assetSearch = page.getByPlaceholder('Search asset name or tag...');
      await assetSearch.fill('UAT-PUMP-001');
      await page.getByText('UAT Test Pump [UAT-PUMP-001]', { exact: true }).click();

      const chooseTargetButton = assignmentDialog.getByRole('button', { name: /Choose PM Part/i });
      await expect(chooseTargetButton).toBeEnabled({ timeout: 10_000 });
      await chooseTargetButton.click();
      const explorerHeading = page.getByRole('heading', { name: 'Choose PM Part', exact: true });
      await expect(explorerHeading).toBeVisible({ timeout: 20_000 });
      const explorerDialog = page.getByRole('dialog').filter({ has: explorerHeading });
      if (expandParentCode) {
        const parentNodeButton = explorerDialog.getByRole('button').filter({ hasText: expandParentCode }).first();
        await expect(parentNodeButton).toBeVisible({ timeout: 20_000 });
        const parentRow = parentNodeButton.locator('..');
        const expandParent = parentRow.getByRole('button', { name: /^Expand / });
        await expect(expandParent).toBeVisible({ timeout: 20_000 });
        await expandParent.click();
      }
      const targetNode = explorerDialog.getByRole('button').filter({ hasText: targetCode }).first();
      await expect(targetNode).toBeVisible({ timeout: 20_000 });
      await targetNode.click();
      await explorerDialog.getByRole('button', { name: 'Use Selected Part', exact: true }).click();
      await expect(explorerHeading).toBeHidden({ timeout: 10_000 });
      await expect(assignmentDialog.getByText(targetCode, { exact: false }).first()).toBeVisible();

      // Exercise the restored template-first path: selecting the template populates
      // all Task Library-backed rows, which remain independently configurable.
      const templateCombobox = assignmentDialog.getByRole('combobox', { name: 'Select Task Template' });
      await expect(templateCombobox).toBeEnabled({ timeout: 10_000 });
      await templateCombobox.click();
      const templateSearch = page.getByPlaceholder('Search PM templates...');
      await templateSearch.fill(templateTitle);
      await page.getByText(templateTitle, { exact: false }).last().click();
      await expect(assignmentDialog.getByText(taskDescription, { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(assignmentDialog.getByText('Tasks:', { exact: false })).toBeVisible();

      // Regression for the sticky Add Task from Library action: the original
      // task toolbar remains the primary action when visible, while scrolling
      // past six imported tasks exposes a usable copy in the dialog header.
      // Exercise both the desktop dialog and mobile bottom sheet without
      // changing the draft assignment or its footer totals.
      for (const viewport of [{ width: 1280, height: 520 }, { width: 390, height: 560 }]) {
        await page.setViewportSize(viewport);
        const currentDialog = page.getByRole('dialog').filter({ has: assignmentHeading });
        const toolbar = currentDialog.getByTestId('pm-assignment-task-toolbar');
        const shortcut = currentDialog.getByTestId('pm-sticky-add-task');
        const total = currentDialog.getByTestId('pm-assignment-footer-total');
        // ResponsiveDialog may remount when changing the desktop/mobile layout.
        // Resolve the *current* toolbar inside the scroll container and scroll
        // synchronously; Playwright's scrollIntoViewIfNeeded can hold a detached
        // element from the previous viewport during this transition.
        await expect.poll(async () => currentDialog.locator('.responsive-dialog-body').evaluate((scrollArea) => {
          const action = scrollArea.querySelector('[data-testid="pm-original-add-task"]');
          if (!action) return false;
          action.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          scrollArea.dispatchEvent(new Event('scroll'));
          const button = action.getBoundingClientRect();
          const viewport = scrollArea.getBoundingClientRect();
          return button.width > 0 && button.height > 0 &&
            button.top >= viewport.top - 1 && button.bottom <= viewport.bottom + 1;
        }), { timeout: 10_000, message: 'Original Add Task action must be inside the mounted dialog viewport' }).toBe(true);
        await expect(toolbar).toBeVisible({ timeout: 10_000 });
        await expect(shortcut).toBeHidden();
        const totalBefore = await total.innerText();
        const body = currentDialog.locator('.responsive-dialog-body');
        const headerLayout = await body.evaluate(node => ({ height: node.clientHeight, width: node.clientWidth }));

        const scrollStatus = await currentDialog.locator('.responsive-dialog-body').evaluate((scrollArea) => {
          scrollArea.scrollTop = scrollArea.scrollHeight;
          scrollArea.dispatchEvent(new Event('scroll'));
          const anchor = scrollArea.querySelector('[data-testid="pm-assignment-task-toolbar"]');
          const area = scrollArea.getBoundingClientRect();
          const target = anchor?.getBoundingClientRect();
          return {
            clientHeight: scrollArea.clientHeight, scrollHeight: scrollArea.scrollHeight,
            scrollTop: scrollArea.scrollTop,
            toolbarVisible: !!target && target.top >= area.top && target.bottom <= area.bottom,
          };
        });
        expect(scrollStatus.scrollTop, 'Task list must really scroll: ' + JSON.stringify(scrollStatus)).toBeGreaterThan(0);
        expect(scrollStatus.toolbarVisible, 'Toolbar must scroll out of view: ' + JSON.stringify(scrollStatus)).toBe(false);
        await expect(shortcut).toBeVisible();
        await expect(shortcut).toBeEnabled();
        await expect.poll(() => body.evaluate(node => ({ height: node.clientHeight, width: node.clientWidth })), { message: 'Showing the header shortcut must not resize the scroll viewport' }).toEqual(headerLayout);
        await shortcut.click();

        const taskPicker = page.getByRole('dialog').filter({
          has: page.getByRole('heading', { name: 'Add Task from Library', exact: true }),
        });
        await expect(taskPicker).toBeVisible();
        await taskPicker.getByRole('button', { name: 'Cancel', exact: true }).click();
        await expect(taskPicker).toBeHidden();
        await expect(total).toHaveText(totalBefore);

        // ResponsiveDialog may remount when changing the desktop/mobile layout.
        // Resolve the *current* toolbar inside the scroll container and scroll
        // synchronously; Playwright's scrollIntoViewIfNeeded can hold a detached
        // element from the previous viewport during this transition.
        await expect.poll(async () => currentDialog.locator('.responsive-dialog-body').evaluate((scrollArea) => {
          const action = scrollArea.querySelector('[data-testid="pm-original-add-task"]');
          if (!action) return false;
          action.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
          scrollArea.dispatchEvent(new Event('scroll'));
          const button = action.getBoundingClientRect();
          const viewport = scrollArea.getBoundingClientRect();
          return button.width > 0 && button.height > 0 &&
            button.top >= viewport.top - 1 && button.bottom <= viewport.bottom + 1;
        }), { timeout: 10_000, message: 'Original Add Task action must be inside the mounted dialog viewport' }).toBe(true);
        await expect(toolbar).toBeVisible({ timeout: 10_000 });
        await expect(shortcut).toBeHidden();
      }
      await page.setViewportSize({ width: 1280, height: 800 });

      const continueButton = assignmentDialog.getByRole('button', { name: 'Continue to Triggers', exact: true });
      await expect(continueButton).toBeEnabled();
      await continueButton.click();
      await expect(assignmentDialog.getByText('Step 2: give every assigned task its own trigger and cadence.', { exact: false })).toBeVisible();

      const nextDue = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const dueInputs = assignmentDialog.locator('input[type="date"]');
      await expect(dueInputs).toHaveCount(templateTaskDescriptions.length);
      for (let index = 0; index < templateTaskDescriptions.length; index += 1) {
        await dueInputs.nth(index).fill(nextDue);
      }
      await assignmentDialog.getByRole('button', { name: /Create PM Assignments?/ }).click();
      await expect(assignmentHeading).toBeHidden({ timeout: 20_000 });
      await expandPmMachine();
      const targetRow = page.getByRole('row').filter({ hasText: targetCode }).first();
      await expect(targetRow).toBeVisible({ timeout: 20_000 });
      // View is intentionally in the responsive, role-aware Actions dropdown.
      await targetRow.getByRole('button', { name: /Actions for/ }).click();
      await page.getByRole('menuitem', { name: 'View', exact: true }).click();
      await expect(page.getByText(taskDescription, { exact: true })).toBeVisible({ timeout: 20_000 });
      await page.keyboard.press('Escape');
    };

    await createDirectPmAssignmentViaUi(directTaskDescription, partCode, assemblyCode);

    const directAssignments = await apiCallWithPlant(
      plannerToken,
      'GET',
      `/api/pm-assignments?assetId=${encodeURIComponent(assetId)}`,
      plantId,
    );
    expect(directAssignments.status).toBe(200);
    const directAssignment = (directAssignments.data.data as any[]).find(
      (item) => item.pmTask?.description === directTaskDescription,
    );
    expect(directAssignment?.scheduleId).toBeNull();
    expect(directAssignment?.assetId).toBe(assetId);
    expect(directAssignment?.componentId).toBe(part.id);
    expect(directAssignment?.pmType).toBe('tbm');

    // A direct part assignment bundle has no legacy PM schedule header. Its
    // persisted cycle must nevertheless appear once in the work-order analytics.
    const beforeBundleAnalytics = await apiCallWithPlant(plannerToken, 'GET', '/api/pm-analytics', plantId);
    expect(beforeBundleAnalytics.status).toBe(200);
    const directBundle = await apiCallWithPlant(plannerToken, 'POST', '/api/pm-assignments/bundle', plantId, {
      assetId,
      assignmentIds: [directAssignment.id],
      planningWindowDays: 45,
      plannedExecutionAt: directAssignment.nextDueDate,
    });
    expect(directBundle.status, JSON.stringify(directBundle.data)).toBe(201);
    expect(directBundle.data.data?.workOrder?.pmScheduleId).toBeNull();
    expect(directBundle.data.data?.materializedAssignments).toBe(1);
    const afterBundleAnalytics = await apiCallWithPlant(plannerToken, 'GET', '/api/pm-analytics', plantId);
    expect(afterBundleAnalytics.status).toBe(200);
    expect(afterBundleAnalytics.data.data?.totalGenerated).toBe(beforeBundleAnalytics.data.data?.totalGenerated + 1);
    expect(afterBundleAnalytics.data.data?.complianceEvaluatedCount).toBe(beforeBundleAnalytics.data.data?.complianceEvaluatedCount);

    // Keep the legacy generation engine covered separately from canonical direct assignments.
    // Seed compatibility schedules through the API so
    // this UAT can continue protecting the legacy generation runtime as well.
    const createLegacyPm = async (title: string, componentId: string, useTemplate = false, expectedStatus = 201) => {
      const created = await apiCall(plannerToken, 'POST', '/api/pm-schedules', {
        title,
        assetId,
        componentId,
        templateId: useTemplate ? templateId : null,
        frequencyType: 'time_day',
        frequencyValue: 1,
        frequencyUnit: 'months',
        nextDueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        estimatedDuration: 1,
        priority: 'high',
        autoGenerateWO: true,
        leadDays: 3,
      });
      expect(created.status,JSON.stringify(created.data)).toBe(expectedStatus);
      if(expectedStatus===201)expect(created.data.data?.componentId).toBe(componentId);
    };

    await createLegacyPm(assemblyPmTitle, assembly.id, false, 400);
    await createLegacyPm(partPmTitle, part.id, true);

    // The canonical planning page now presents direct target assignments only.
    // Legacy compatibility schedules remain covered through their API and generation engine below.
    await page.goto('/#/pm-schedules');
    await page.reload();
    await expect(page.getByRole('main').getByRole('heading', { name: 'PM Schedules', exact: true })).toBeVisible({ timeout: 20_000 });
    await expandPmMachine();
    const refreshedTargetRow = page.getByRole('row').filter({ hasText: partCode }).first();
    await expect(refreshedTargetRow).toBeVisible({ timeout: 20_000 });

    const schedules = await apiCall(plannerToken, 'GET', `/api/pm-schedules?assetId=${encodeURIComponent(assetId)}`);
    expect(schedules.status).toBe(200);
    const assemblySchedule = (schedules.data.data as any[]).find((item) => item.title === assemblyPmTitle);
    const partSchedule = (schedules.data.data as any[]).find((item) => item.title === partPmTitle);
    expect(assemblySchedule).toBeUndefined();
    expect(partSchedule?.componentId).toBe(part.id);
    expect(partSchedule?.templateId).toBe(templateId);
    expect(partSchedule?.template?.title).toBe(templateTitle);
    expect(partSchedule?.template?._count?.tasks).toBe(6);

    // Prove the targeted PM survives automation: force only this newly-created
    // part schedule due, execute the real PM check-due endpoint, then verify the
    // generated preventive WO links back to the exact part while retaining the
    // parent machine asset.
    const dueAt = new Date(Date.now() - 60_000).toISOString();
    const dueUpdate = await apiCall(plannerToken, 'PUT', `/api/pm-schedules/${partSchedule.id}`, {
      nextDueDate: dueAt,
      autoGenerateWO: true,
      leadDays: 0,
      isActive: true,
    });
    expect(dueUpdate.status).toBe(200);

    const generation = await apiCall(plannerToken, 'POST', '/api/pm-schedules/check-due', {});
    expect(generation.status).toBe(200);
    const generatedResult = (generation.data.data?.results as any[] | undefined)?.find(
      (item) => item.scheduleId === partSchedule.id && item.skipped === false,
    );
    expect(generatedResult?.workOrderId).toBeTruthy();

    const generatedWo = await apiCall(plannerToken, 'GET', `/api/work-orders/${generatedResult.workOrderId}`);
    expect(generatedWo.status).toBe(200);
    expect(generatedWo.data.data?.assetId).toBe(assetId);
    expect(generatedWo.data.data?.pmSchedule?.id).toBe(partSchedule.id);
    expect(
      (generatedWo.data.data?.workOrderComponents as any[] | undefined)?.some(
        (link) => link.componentRegistry?.id === part.id
          && link.componentRegistry?.componentCode === partCode,
      ),
    ).toBe(true);
  });
});