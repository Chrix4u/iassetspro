/**
 * Scenario A — Single Technician Full Lifecycle (UAT-01)
 *
 * Deterministic industrial lifecycle using real seeded inventory/tool records:
 * MR → approval → WO → execution → labor → material/tool custody → measurement
 * → material reconciliation → completion → verification → planner close → reports.
 */
import { test, expect, type BrowserContext } from '@playwright/test';
import { authenticateAs, navigateToWODetail, expectWODetailStatus } from './helpers/auth';
import {
  getToken,
  approveMR,
  convertMR,
  startWO,
  logTime,
  completeWO,
  verifyWO,
  closeWO,
  getWO,
  getMR,
  lookupUserByKey,
  lookupAssetId,
  lookupPlantId,
  lookupToolId,
  expectFailure,
  apiCall,
} from './helpers/api';

const BASE = (process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

test('UAT-01: Scenario A — Single-Tech Full Lifecycle', async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const fixtureYear = 2025 - testInfo.retry;
  const fixtureDay = [3,4,6][testInfo.retry] ?? 3;
  const fixtureDate = new Date(Date.UTC(fixtureYear,2,fixtureDay)).toISOString().slice(0,10);
  const context: BrowserContext = await browser.newContext();

  let mrId = '';
  let woId = '';
  let assetId = '';
  let plantId = '';
  let componentId = '';
  let techSingleUserId = '';
  let techAssistantUserId = '';
  let supervisorUserId = '';
  let toolRequestId = '';
  let materialRequestId = '';
  let materialItemId = '';
  let materialUnitCost = 0;
  let realToolId = '';

  try {
    const plannerToken = await getToken('planner');
    techSingleUserId = await lookupUserByKey(plannerToken, 'tech_single');
    techAssistantUserId = await lookupUserByKey(plannerToken, 'tech_assistant');
    supervisorUserId = await lookupUserByKey(plannerToken, 'supervisor');
    assetId = await lookupAssetId(plannerToken, 'UAT-PUMP-001');
    plantId = await lookupPlantId(plannerToken, 'PLANT-A');
    realToolId = await lookupToolId(plannerToken, 'UAT-CAL-VALID');

    const { status: componentLookupStatus, data: componentLookupData } = await apiCall(
      plannerToken,
      'GET',
      `/api/component-registry?assetId=${encodeURIComponent(assetId)}&search=${encodeURIComponent('UAT-PUMP-BRG-DE')}`,
    );
    expect(componentLookupStatus).toBe(200);
    expect(componentLookupData.success).toBe(true);
    const pumpComponent = (componentLookupData.data as Array<any>).find(
      (component) => component.componentCode === 'UAT-PUMP-BRG-DE',
    );
    expect(pumpComponent).toBeTruthy();
    componentId = pumpComponent.id;

    // Maintenance technicians must not gain the full Inventory workspace merely
    // because they need to select a material for a repair.
    const techLookupToken = await getToken('tech_single');
    const blockedInventory = await apiCall(
      techLookupToken,
      'GET',
      `/api/inventory?search=${encodeURIComponent('UAT-BRG-6205')}&plantId=${plantId}`,
    );
    expect(blockedInventory.status).toBe(403);

    const { status: lookupStatus, data: lookupData } = await apiCall(
      techLookupToken,
      'GET',
      `/api/inventory?mode=lookup&search=${encodeURIComponent('UAT-BRG-6205')}&plantId=${plantId}`,
    );
    expect(lookupStatus).toBe(200);
    const lookupMaterial = (lookupData.data as Array<any>).find((item) => item.itemCode === 'UAT-BRG-6205');
    expect(lookupMaterial).toBeTruthy();
    expect(lookupMaterial.unitCost).toBeUndefined();
    materialItemId = lookupMaterial.id;

    // Store custody roles retain the authoritative inventory workspace/cost view.
    const storeLookupToken = await getToken('storekeeper');
    const { status: inventoryStatus, data: inventoryData } = await apiCall(
      storeLookupToken,
      'GET',
      `/api/inventory?search=${encodeURIComponent('UAT-BRG-6205')}&plantId=${plantId}`,
    );
    expect(inventoryStatus).toBe(200);
    const material = (inventoryData.data as Array<any>).find((item) => item.itemCode === 'UAT-BRG-6205');
    expect(material).toBeTruthy();
    materialUnitCost = Number(material.unitCost);
    expect(materialUnitCost).toBe(120);

    await test.step('A1: Requester creates Maintenance Request', async () => {
      const token = await getToken('requester');
      const { status, data } = await apiCall(token, 'POST', '/api/maintenance-requests', {
        title: 'UAT-SingleTech-Pump-Vibration',
        description: 'Abnormal vibration at 3000 RPM on centrifugal pump. Needs bearing inspection.',
        assetId,
        priority: 'high',
        plantId,
        supervisorId: supervisorUserId,
      });
      expect(status).toBe(201);
      expect(data.success).toBe(true);
      const mr = data.data;
      mrId = mr.id;
      expect(mrId).toBeTruthy();
      expect(mr.requestNumber).toMatch(/^MR-\d{6}-\d{4}$/);
      expect(mr.supervisorId).toBe(supervisorUserId);
      expect((await getMR(token, mrId)).status).toBe('pending');
    });

    await test.step('A2: Supervisor approves Maintenance Request', async () => {
      const token = await getToken('supervisor');
      const result = await approveMR(token, mrId);
      expect(result.status).toBe('approved');
      expect((await getMR(token, mrId)).status).toBe('approved');
    });

    await test.step('A3: Planner converts MR to WO, assigns technician, and links component', async () => {
      const token = await getToken('planner');
      const wo = await convertMR(token, mrId, {
        assignedTo: techSingleUserId,
        assignedSupervisorId: supervisorUserId,
        tradeActivity: 'mechanical',
        workOrderType: 'corrective',
        priority: 'high',
      });
      woId = wo.id;
      expect(woId).toBeTruthy();
      expect(wo.woNumber).toMatch(/^WO-\d{6}-\d{4}$/);
      const fetched = await getWO(token, woId);
      expect(fetched.status).toBe('assigned');
      expect(fetched.assignedTo).toBe(techSingleUserId);
      expect((await getMR(token, mrId)).status).toBe('converted');

      const { status: componentLinkStatus, data: componentLinkData } = await apiCall(
        token,
        'PUT',
        `/api/work-orders/${woId}/components`,
        { componentIds: [componentId] },
      );
      expect(componentLinkStatus).toBe(200);
      expect(componentLinkData.success).toBe(true);
      expect(componentLinkData.data).toHaveLength(1);
      expect(componentLinkData.data[0].componentRegistryId).toBe(componentId);
      expect(componentLinkData.data[0].componentRegistry?.componentCode).toBe('UAT-PUMP-BRG-DE');
    });

    await test.step('A4: Technician starts work', async () => {
      const token = await getToken('tech_single');
      await startWO(token, woId);
      const fetched = await getWO(token, woId);
      expect(fetched.status).toBe('in_progress');
      expect(fetched.actualStart).toBeTruthy();

      await authenticateAs(context, 'tech_single');
      const page = await context.newPage();
      await navigateToWODetail(page, woId);
      await expectWODetailStatus(page, 'in_progress');
      await page.close();
    });

    await test.step('A5: Technician stops live timer then records 2.5 manual labor hours', async () => {
      const token = await getToken('tech_single');
      const { status: stopStatus, data: stopData } = await apiCall(
        token,
        'POST',
        `/api/work-orders/${woId}/time-logs/stop`,
        {},
      );
      expect(stopStatus).toBe(200);
      expect(stopData.success).toBe(true);
      expect(stopData.data.closedTimers).toBeGreaterThanOrEqual(1);

      const timeLog = await logTime(token, woId, {
        action: 'start',
        manualHours: 2.5,
        notes: 'Disassembled pump casing and replaced bearing',
      });
      expect(timeLog.id).toBeTruthy();
      expect((await getWO(token, woId)).actualHours).toBeGreaterThanOrEqual(2.5);
    });

    await test.step('A6: Real inventory bearing is requested, approved and issued', async () => {
      const techToken = await getToken('tech_single');
      const supToken = await getToken('supervisor');
      const storeToken = await getToken('storekeeper');

      const { status: createStatus, data: createData } = await apiCall(
        techToken,
        'POST',
        '/api/repairs/material-requests',
        {
          workOrderId: woId,
          itemId: materialItemId,
          itemName: 'UAT Bearing 6205',
          quantityRequested: 2,
          unit: 'each',
          urgency: 'normal',
          reason: 'Replacement bearings for pump overhaul',
        },
      );
      expect(createStatus).toBe(201);
      materialRequestId = createData.data.id;
      expect(createData.data.itemId).toBe(materialItemId);
      expect(Number(createData.data.unitCost)).toBe(materialUnitCost);

      const { status: supervisorStatus, data: supervisorData } = await apiCall(
        supToken,
        'POST',
        `/api/repairs/material-requests/${materialRequestId}`,
        { action: 'supervisor_approve' },
      );
      expect(supervisorStatus).toBe(200);
      expect(supervisorData.data.status).toBe('supervisor_approved');

      const { status: storeStatus, data: storeData } = await apiCall(
        storeToken,
        'POST',
        `/api/repairs/material-requests/${materialRequestId}`,
        { action: 'storekeeper_approve' },
      );
      expect(storeStatus).toBe(200);
      expect(storeData.data.status).toBe('storekeeper_approved');

      const { status: issueStatus, data: issueData } = await apiCall(
        storeToken,
        'POST',
        `/api/repairs/material-requests/${materialRequestId}`,
        { action: 'issue' },
      );
      expect(issueStatus).toBe(200);
      expect(issueData.data.status).toBe('issued');
      expect(Number(issueData.data.quantityIssued)).toBe(2);
    });

    await test.step('A7: Real calibrated tool is requested, approved and issued', async () => {
      const techToken = await getToken('tech_single');
      const supToken = await getToken('supervisor');
      const storeToken = await getToken('storekeeper');

      const { status: createStatus, data: createData } = await apiCall(
        techToken,
        'POST',
        '/api/repairs/tool-requests',
        {
          workOrderId: woId,
          reason: 'Need calibrated tool for bearing installation',
          urgency: 'normal',
          items: [{ toolId: realToolId, toolName: 'UAT-CAL-VALID', quantityRequested: 1 }],
        },
      );
      expect(createStatus).toBe(201);
      toolRequestId = createData.data.id;
      const toolLineId = createData.data.items[0].id;

      expect((await apiCall(supToken, 'POST', `/api/repairs/tool-requests/${toolRequestId}`, { action: 'supervisor_approve' })).status).toBe(200);
      expect((await apiCall(storeToken, 'POST', `/api/repairs/tool-requests/${toolRequestId}`, { action: 'storekeeper_approve' })).status).toBe(200);

      const { status: issueStatus, data: issueData } = await apiCall(
        storeToken,
        'POST',
        `/api/repairs/tool-requests/${toolRequestId}`,
        { action: 'issue', issuedItems: [{ itemId: toolLineId, quantityIssued: 1 }] },
      );
      expect(issueStatus).toBe(200);
      expect(issueData.data.status).toBe('issued');
    });

    await test.step('A8: Technician records configured component condition measurement', async () => {
      const token = await getToken('tech_single');
      const { status: optionsStatus, data: optionsData } = await apiCall(
        token,
        'GET',
        `/api/work-orders/${woId}/measurements?componentId=${encodeURIComponent(componentId)}`,
      );
      expect(optionsStatus).toBe(200);
      expect(optionsData.success).toBe(true);
      const configuredPoint = (optionsData.options as Array<any>).find(
        (option) => option.componentId === componentId && option.parameterKey === 'vibration',
      );
      expect(configuredPoint).toBeTruthy();
      expect(configuredPoint.selectable).toBe(true);
      expect(configuredPoint.unit).toBe('mm/s');
      expect(Number(configuredPoint.acceptableMax)).toBe(4.5);

      const { status, data } = await apiCall(
        token,
        'POST',
        `/api/work-orders/${woId}/measurements`,
        {
          componentId: configuredPoint.componentId,
          parameterKey: configuredPoint.parameterKey,
          value: 0.45,
        },
      );
      expect(status).toBe(201);
      expect(data.success).toBe(true);
      expect(data.data.componentId).toBe(componentId);
      expect(data.data.parameterKey).toBe('vibration');
      expect(data.data.unit).toBe('mm/s');
      expect(Number(data.data.maxThreshold)).toBe(4.5);
      expect(Number(data.data.value)).toBe(0.45);
      expect(data.data.isAlarm).toBe(false);

      const { status: readStatus, data: measData } = await apiCall(
        token,
        'GET',
        `/api/work-orders/${woId}/measurements?componentId=${encodeURIComponent(componentId)}`,
      );
      expect(readStatus).toBe(200);
      expect(measData.success).toBe(true);
      const reading = (measData.data as Array<any>).find((entry) => entry.id === data.data.id);
      expect(reading).toBeTruthy();
      expect(reading.componentId).toBe(componentId);
      expect(reading.parameterKey).toBe('vibration');
    });

    await test.step('A9: Dual-confirmed tool transfer, recipient return and material reconciliation', async () => {
      const techToken = await getToken('tech_single');
      const storeToken = await getToken('storekeeper');

      const { data: toolReq } = await apiCall(techToken, 'GET', `/api/repairs/tool-requests/${toolRequestId}`);
      const toolLineId = toolReq.data.items[0].id;
      const otherTechToken = await getToken('tech_assistant');

      const blockedReturn = await expectFailure(
        otherTechToken,
        'POST',
        `/api/repairs/tool-requests/${toolRequestId}`,
        {
          action: 'return',
          returnedItems: [{ itemId: toolLineId, quantityReturned: 1, conditionAtReturn: 'good' }],
        },
      );
      expect(blockedReturn.status).toBe(403);
      expect(String(blockedReturn.data.error)).toContain('technician/custodian');

      const blockedTransfer = await expectFailure(
        otherTechToken,
        'POST',
        '/api/repairs/tool-transfers',
        {
          toolId: realToolId,
          fromUserId: techSingleUserId,
          toUserId: techAssistantUserId,
          reason: 'Custody validation test',
        },
      );
      expect(blockedTransfer.status).toBe(403);
      expect(String(blockedTransfer.data.error)).toContain('current tool custodian');

      const transfer = await apiCall(techToken, 'POST', '/api/repairs/tool-transfers', {
        toolId: realToolId, toUserId: techAssistantUserId, reason: 'UAT physical custody handover',
      });
      expect(transfer.status, JSON.stringify(transfer.data)).toBe(201);
      const transferId = transfer.data.data.id;
      const transferPath = `/api/repairs/tool-transfers/${transferId}`;
      const action = (token: string, action: string, extra = {}) => apiCall(token, 'POST', transferPath, { action, ...extra });
      expect((await action(otherTechToken, 'storekeeper_approve')).status).toBe(403);
      const approved = await action(storeToken, 'storekeeper_approve', { toolConditionAtTransfer: 'good' });
      expect(approved.status).toBe(200);
      expect(approved.data.data.status).toBe('awaiting_handover');
      const handed = await action(techToken, 'from_user_accept');
      expect(handed.status).toBe(200);
      expect(handed.data.data.status).toBe('awaiting_handover');
      expect((await apiCall(techToken, 'GET', `/api/repairs/tool-requests/${toolRequestId}`)).data.data.items[0].quantityTransferred).toBe(0);
      const received = await action(otherTechToken, 'to_user_accept');
      expect(received.status, JSON.stringify(received.data)).toBe(200);
      expect(received.data.data.status).toBe('transferred');
      const original = (await apiCall(techToken, 'GET', `/api/repairs/tool-requests/${toolRequestId}`)).data.data;
      expect(original.status).toBe('transferred');
      expect(original.items[0].quantityTransferred).toBe(1);
      const custodyList = await apiCall(storeToken, 'GET', `/api/repairs/tool-requests?workOrderId=${woId}&limit=100`);
      expect(custodyList.status).toBe(200);
      const custody = custodyList.data.data.find((r: any) => r.requestedById === techAssistantUserId && r.source === 'technician_transfer_custody');
      expect(custody).toBeTruthy();
      expect(custody.status).toBe('issued');
      expect(custody.items[0].quantityIssued).toBe(1);
      expect(custody.items[0].quantityReturned).toBe(0);
      const blockedCompletion=await expectFailure(techToken,'POST',`/api/work-orders/${woId}/complete`,{notes:'Cannot close while receiver retains the transferred tool'});
      expect(blockedCompletion.status).toBe(422);
      expect(blockedCompletion.data.blockers.some((b:{code:string})=>b.code==='TOOLS_ISSUED')).toBe(true);

      expect((await apiCall(techToken, 'POST', `/api/repairs/tool-requests/${custody.id}`, { action: 'return', returnedItems: [{ itemId: custody.items[0].id, quantityReturned: 1, conditionAtReturn: 'good' }] })).status).toBe(403);
      const returnResult = await apiCall(otherTechToken, 'POST', `/api/repairs/tool-requests/${custody.id}`, {
        action: 'return', returnedItems: [{ itemId: custody.items[0].id, quantityReturned: 1, conditionAtReturn: 'good' }],
      });
      expect(returnResult.status, JSON.stringify(returnResult.data)).toBe(200);
      expect(returnResult.data.data.status).toBe('pending_return');
      const { status: confirmStatus, data: confirmData } = await apiCall(storeToken, 'POST', `/api/repairs/tool-requests/${custody.id}`, { action: 'storekeeper_confirm_return' });
      expect(confirmStatus).toBe(200);
      expect(confirmData.data.status).toBe('returned');
      expect((await apiCall(storeToken, 'GET', `/api/repairs/tool-requests/${custody.id}`)).data.data.items[0].quantityReturned).toBe(1);

      const { status: consumeStatus } = await apiCall(
        techToken,
        'POST',
        `/api/repairs/material-requests/${materialRequestId}`,
        { action: 'consume_material', approvedQuantity: 1 },
      );
      expect(consumeStatus).toBe(200);

      const { status: returnStatus } = await apiCall(
        storeToken,
        'POST',
        `/api/repairs/material-requests/${materialRequestId}`,
        { action: 'record_return', quantityReturned: 1, returnCondition: 'serviceable' },
      );
      expect(returnStatus).toBe(200);

      const { status: reconcileStatus, data: reconcileData } = await apiCall(
        storeToken,
        'POST',
        `/api/repairs/material-requests/${materialRequestId}`,
        { action: 'reconcile' },
      );
      expect(reconcileStatus).toBe(200);
      expect(reconcileData.data.status).toBe('closed');

      const { data: materialReq } = await apiCall(
        techToken,
        'GET',
        `/api/repairs/material-requests/${materialRequestId}`,
      );
      expect(Number(materialReq.data.quantityIssued)).toBe(2);
      expect(Number(materialReq.data.consumedQty)).toBe(1);
      expect(Number(materialReq.data.wastedQty ?? 0)).toBe(0);
      expect(Number(materialReq.data.quantityReturned)).toBe(1);
    });

    await test.step('A9b: Capture three completed engineering outages and reject invalid or duration-only records', async () => {
      const token = await getToken('tech_single');
      const path = `/api/work-orders/${woId}/downtime`;
      const missingTimes = await apiCall(token, 'POST', '/api/repairs/downtime', { workOrderId: woId, reason: 'Invalid duration-only fixture', durationMinutes: 60 });
      expect(missingTimes.status).toBe(400);
      for (const hour of [7, 9, 11]) {
        const start = new Date(Date.UTC(fixtureYear,2,fixtureDay,hour)).toISOString();
        const end = new Date(Date.UTC(fixtureYear,2,fixtureDay,hour+1)).toISOString();
        const logged = await apiCall(token, 'POST', path, { downtimeStart:start, downtimeEnd:end, category:'unplanned', reason:'UAT engineering breakdown and restoration' });
        expect(logged.status, JSON.stringify(logged.data)).toBe(201);
        expect(logged.data.data).toMatchObject({ durationMinutes:60, assetId, plantId, downtimeStart:start, downtimeEnd:end });
      }
      const invalid = await apiCall(token, 'POST', path, { downtimeStart:'2025-03-03T10:00:00Z',downtimeEnd:'2025-03-03T09:00:00Z',reason:'Invalid reversed interval' });
      expect(invalid.status).toBe(400);
    });

    await test.step('A10: Technician completes WO with authoritative cost snapshot', async () => {
      const token = await getToken('tech_single');
      await completeWO(token, woId, 'Bearing replaced. Vibration normalized. All resources reconciled.');

      const fetched = await getWO(token, woId);
      expect(fetched.status).toBe('completed');
      expect(fetched.actualHours).toBeGreaterThanOrEqual(2.5);
      expect(Number(fetched.partsCost)).toBe(materialUnitCost);
      expect(fetched.laborCurrency).toBe('GHS');

      await authenticateAs(context, 'tech_single');
      const page = await context.newPage();
      await navigateToWODetail(page, woId);
      await expectWODetailStatus(page, 'completed');
      await page.close();
    });

    await test.step('A11: Supervisor verifies WO', async () => {
      const token = await getToken('supervisor');
      await verifyWO(token, woId, 4);
      expect((await getWO(token, woId)).status).toBe('verified');
    });

    await test.step('A12: Planner closes and locks WO', async () => {
      const token = await getToken('planner');
      await closeWO(token, woId);
      const fetched = await getWO(token, woId);
      expect(fetched.status).toBe('closed');
      expect(fetched.isLocked).toBe(true);
      expect(Number(fetched.partsCost)).toBe(materialUnitCost);
      expect(fetched.laborCurrency).toBe('GHS');

      await authenticateAs(context, 'planner');
      const page = await context.newPage();
      await navigateToWODetail(page, woId);
      await expectWODetailStatus(page, 'closed');
      await page.close();
    });

    await test.step('A13: Closed WO cannot be restarted or modified', async () => {
      const techToken = await getToken('tech_single');
      const { status: startStatus } = await expectFailure(techToken, 'POST', `/api/work-orders/${woId}/start`);
      expect(startStatus).toBeGreaterThanOrEqual(400);
      const { status: measStatus } = await expectFailure(
        techToken,
        'POST',
        `/api/work-orders/${woId}/measurements`,
        { componentId, parameterKey: 'vibration', value: 99, unit: 'mm/s' },
      );
      expect(measStatus).toBeGreaterThanOrEqual(400);
    });

    await test.step('A14: Closed WO PDF pack is a real PDF', async () => {
      const token = await getToken('planner');
      const res = await fetch(`${BASE}/api/work-orders/${woId}/closed-pack`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type') || '').toContain('application/pdf');
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect(bytes.length).toBeGreaterThan(100);
      expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('%PDF');
    });

    await test.step('A15: Closed WO XLSX export responds successfully', async () => {
      const token = await getToken('planner');
      const res = await fetch(`${BASE}/api/repairs/reports/xlsx`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportType: 'work-order', format: 'xlsx', filters: { status: 'closed', plantId } }),
      });
      expect(res.status).toBe(200);
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect(bytes.length).toBeGreaterThan(100);
      expect(String.fromCharCode(...bytes.slice(0, 2))).toBe('PK');
    });
    await test.step('A16: Real weekly entry, independent review and management reports reconcile with engineering outages', async () => {
      const production = await getToken('production_manager');
      const reviewer = await getToken('plant_manager');
      const path = '/api/production-records/weekly';
      const period = { assetId, year:fixtureYear, week:10 };
      const record = { at:1440, st:480, dt:180 };
      const submission = await apiCall(production,'POST',path,{...period,action:'submit',record});
      expect(submission.status,JSON.stringify(submission.data)).toBe(200);
      expect(submission.data.data.status).toBe('submitted');
      const read = await apiCall(production,'GET',path+'?year='+fixtureYear+'&week=10&search=UAT-PUMP-001');
      expect(read.status,JSON.stringify(read.data)).toBe(200);
      const row = read.data.data.rows.find((r:any)=>r.assetId===assetId);
      expect(row).toBeTruthy();
      expect(row.inputs).toEqual(record);
      expect(row.engineering).toMatchObject({downtimeMinutes:180,failures:3,provisional:false});
      expect(row.metrics.mtbf.value).toBe(320);
      expect(row.metrics.mttr.value).toBe(60);
      expect(row.metrics.availabilityPct.value).toBeCloseTo(84.21,2);
      expect(row.metrics.utilizationPct.value).toBeCloseTo(66.67,2);
      expect((await apiCall(production,'POST',path+'/review',{...period,decision:'approve'})).status).toBe(403);
      const approval=await apiCall(reviewer,'POST',path+'/review',{...period,decision:'approve'});
      expect(approval.status,JSON.stringify(approval.data)).toBe(200);
      expect(approval.data.data.status).toBe('approved');
      expect((await apiCall(production,'POST',path,{...period,action:'save',record:{...record,dt:120}})).status).toBe(409);
      for(const kind of ['week','month','quarter','year']){
        const report=await apiCall(production,'GET','/api/production-records/analytics?groupBy=machine&at='+fixtureDate+'&period='+kind);
        expect(report.status,JSON.stringify(report.data)).toBe(200);
        const machine=report.data.data.groups.find((g:any)=>g.group==='UAT-PUMP-001');
        expect(machine).toMatchObject({atTotal:1440,stTotal:480,otTotal:960,dtPTotal:180,dtETotal:180,nfTotal:3,mtbf:320,mttr:60});
      }
      const headers={Authorization:'Bearer '+production};
      const workbook=await fetch(BASE+path+'/excel?mode=reliability&year='+fixtureYear+'&week=10&search=UAT-PUMP-001',{headers});
      expect(workbook.status).toBe(200);
      const bytes=new Uint8Array(await workbook.arrayBuffer());
      expect(String.fromCharCode(...bytes.slice(0,2))).toBe('PK');
      const printable=await fetch(BASE+path+'/report?year='+fixtureYear+'&week=10',{headers});
      expect(printable.status).toBe(200);
      const html=await printable.text();
      expect(html).toContain('UAT-PUMP-001');
      expect(html).toContain('Engineering Downtime (DT-E)');
      expect(html).toContain('84.21');
    });

    await test.step('A17: Actual management exports include labor, downtime, costs and resource custody', async () => {
      const token=await getToken('planner');
      for(const reportType of ['labor','downtime','cost','asset-history','material-reconciliation','tool-custody','closure-audit']){
        const response=await fetch(BASE+'/api/repairs/reports/xlsx',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({reportType,filters:{plantId}})});
        expect(response.status,reportType+' export').toBe(200);
        const bytes=new Uint8Array(await response.arrayBuffer());
        expect(bytes.length).toBeGreaterThan(100);
        expect(String.fromCharCode(...bytes.slice(0,2))).toBe('PK');
      }
    });
  } finally {
    await context.close();
  }
});
