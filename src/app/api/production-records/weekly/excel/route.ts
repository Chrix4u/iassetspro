import { readWeeklyInputCell, weeklyMetricHeading } from '@/lib/weekly-reporting-labels';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, isAdmin, hasPermission } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { writeWeeklyRecord, validatePeriod } from '@/services/weeklyRecordWrite.service';
import { validateWeeklyRecord, weekBounds } from '@/lib/weekly-record-validation';
import { computeWeeklyReportingMetrics } from '@/lib/weekly-reporting-metrics';
import { classifyReconciliation, DEFAULT_TOLERANCE } from '@/lib/reconciliation-engine';
import { unionIntervals } from '@/lib/outage-downtime';
import { openOutageEffectiveEnd } from '@/lib/period-analytics';
import * as XLSX from 'xlsx';

/**
 * Excel endpoints — corrected (P1.10).
 *
 * GET ?mode=template   — downloadable BLANK weekly template (header + example row).
 * GET ?mode=reliability — comprehensive reliability export: production values,
 *                        engineering DT-E, variance + all calculated indicators.
 * GET (default)        — filtered production-records export for the week.
 * POST ?preview=true   — IMPORT PREVIEW: parsed rows, duplicate-machine detection,
 *                        invalid-value detection, approved-record lock detection,
 *                        row-level error report — NOTHING is written.
 * POST                 — COMMIT import: rows routed through the shared write
 *                        service (approved/reconciled records are protected;
 *                        imports land as drafts; nothing auto-submits).
 *
 * All mutations flow through weeklyRecordWrite.service — identical
 * authorization, validation and audited-revision rules as manual entry.
 */

const TEMPLATE_COLUMNS = [
  'Machine Code', 'Machine Name',
  weeklyMetricHeading('at'), weeklyMetricHeading('st'), weeklyMetricHeading('dtP'),
  'Remarks',
] as const;

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function xlsxResponse(sheet: string, rows: Record<string, unknown>[], name: string) {
  // Header: template columns first, then any computed columns present.
  const keys = [...TEMPLATE_COLUMNS, ...Object.keys(rows[0] ?? {}).filter((k) => !TEMPLATE_COLUMNS.includes(k as never))];
  const ws = XLSX.utils.json_to_sheet(rows, { header: keys });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${name}"`,
    },
  });
}

export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
    if (!hasPermission(session, 'production_records.view')) {
      return json({ success: false, error: 'Forbidden — production_records.view required' }, 403);
    }

    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('mode') ?? 'production';
    const year = Number(searchParams.get('year'));
    const week = Number(searchParams.get('week'));

    // Blank weekly template (P1.10) — period not required.
    if (mode === 'template') {
      const example = {
        'Machine Code': 'MCA',
        'Machine Name': 'MCA — Continuous Bleaching Range',
        [weeklyMetricHeading('at')]: 1440,
        [weeklyMetricHeading('st')]: 480,
        [weeklyMetricHeading('dtP')]: 180,
        Remarks: 'example row — delete before import',
      };
      return xlsxResponse(`Template`, [example], 'weekly-records-template.xlsx');
    }

    if (!validatePeriod(year, week)) {
      return json({ success: false, error: 'year and week are required (ISO)' }, 400);
    }
    const { weekStartDate, weekEndDate } = weekBounds(year, week);
    const nextWeekStart = new Date(weekStartDate.getTime() + 7 * 86400000);
    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }

    const where: Record<string, unknown> = { isActive: true };
    if (plantScope?.plantId) where.plantId = plantScope.plantId;
    else if (!plantScope.isSystemWide) where.plantId = { in: plantScope.accessiblePlantIds ?? [] };
    // honor same filters as the table:
    for (const [p, k] of [['departmentId', 'departmentId'], ['productionLineId', 'productionLineId']] as const) {
      const v = searchParams.get(p);
      if (v) where[k] = v;
    }
    const search = searchParams.get('search')?.toLowerCase();
    if (search) {
      where.OR = [
        { assetTag: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
      ];
    }
    const statusFilter = searchParams.get('status');
    const discrepancyOnly = searchParams.get('discrepancyOnly') === 'true';

    const assets = await db.asset.findMany({
      where,
      select: { id: true, assetTag: true, name: true },
      orderBy: { assetTag: 'asc' },
    });
    const assetIds = assets.map((a) => a.id);
    const records = await db.weeklyMachineOperatingRecord.findMany({ where: { year, week, assetId: { in: assetIds } } });
    const byAsset = new Map(records.map((r) => [r.assetId, r]));

    const outages = assetIds.length
      ? await db.machineOutageEvent.findMany({
          where: {
            assetId: { in: assetIds },
            occurredAt: { lt: nextWeekStart },
            OR: [{ restoredAt: null }, { restoredAt: { gte: weekStartDate } }],
          },
        })
      : [];
    const outByAsset = new Map<string, typeof outages>();
    for (const o of outages) {
      const g = outByAsset.get(o.assetId) ?? [];
      g.push(o);
      outByAsset.set(o.assetId, g);
    }

    // Build computed rows with the SAME logic as the weekly GET route.
    let rowIndex = 0;
    const rows: Record<string, unknown>[] = [];
    for (const asset of assets) {
      rowIndex += 1;
      const record = byAsset.get(asset.id) ?? null;
      const engOutages = outByAsset.get(asset.id) ?? [];
      const asOf = new Date();
      const unioned = unionIntervals(
        engOutages.filter((o) => !o.isPlanned && !o.operationalRepair).map((o) => ({
          start: o.occurredAt,
          end: openOutageEffectiveEnd(o.restoredAt, o.occurredAt, nextWeekStart, asOf),
          provisional: o.restoredAt == null, planned: o.isPlanned,
        })),
      );
      let dtE = 0;
      for (const iv of unioned) {
        const cs = Math.max(iv.start.getTime(), weekStartDate.getTime());
        const ce = Math.min(iv.end.getTime(), nextWeekStart.getTime());
        if (ce > cs) dtE += (ce - cs) / 60000;
      }
      dtE = Math.round(dtE);
      const nf = engOutages.filter(
        (o) => !o.isPlanned && !o.operationalRepair && o.failureClassified !== 'non_qualifying'
          && o.occurredAt >= weekStartDate && o.occurredAt < nextWeekStart,
      ).length;
      const engineeringOpen = engOutages.some((o) => o.restoredAt == null);

      const at = record?.availableMinutes ?? null;
      const st = record?.totalStoppageMinutes ?? null;
      const dtP = record?.productionRepairDowntimeMinutes ?? null;
      const metrics = computeWeeklyReportingMetrics({ at, st, dtP, dtE, nf, engineeringOpen });
      const recon = classifyReconciliation({
        productionMinutes: dtP,
        engineeringMinutes: dtE,
        engineeringProvisional: engineeringOpen,
        productionRecordSubmitted: record != null && record.status !== 'draft',
      }, DEFAULT_TOLERANCE);

      const statusCell = record?.status ?? 'missing';
      if (statusFilter && statusCell !== statusFilter) continue;
      if (discrepancyOnly && !['discrepancy', 'production_missing', 'engineering_open', 'under_investigation'].includes(recon.status)) continue;

      const num = (v: number | null) => (v == null ? '' : v);
      const base: Record<string, unknown> = {
        '#': rowIndex,
        'Machine Code': asset.assetTag,
        'Machine Name': asset.name,
        [weeklyMetricHeading('at')]: num(at),
        [weeklyMetricHeading('st')]: num(st),
        [weeklyMetricHeading('dtP')]: num(dtP),
        Remarks: record?.remarks ?? '',
      };
      if (mode === 'reliability') {
        Object.assign(base, {
          [weeklyMetricHeading('dtE')]: dtE,
          [weeklyMetricHeading('variance')]: recon.varianceMinutes ?? '',
          [weeklyMetricHeading('ot')]: metrics.ot.na ? 'N/A' : Math.round(metrics.ot.value!),
          [weeklyMetricHeading('nf')]: nf,
          [weeklyMetricHeading('mtbf')]: metrics.mtbf.na ? 'N/A' : Math.round(metrics.mtbf.value!),
          [weeklyMetricHeading('mttr')]: metrics.mttr.na ? 'N/A' : Math.round(metrics.mttr.value!),
          [weeklyMetricHeading('avail')]: metrics.availabilityPct.na ? 'N/A' : metrics.availabilityPct.value!.toFixed(2),
          [weeklyMetricHeading('failRate')]: metrics.failureRatePer100OpMinutes.na ? 'N/A' : metrics.failureRatePer100OpMinutes.value!.toFixed(4),
          [weeklyMetricHeading('util')]: metrics.utilizationPct.na ? 'N/A' : metrics.utilizationPct.value!.toFixed(2),
          'Record Status': statusCell,
          'Reconciliation': recon.status,
          'Data Complete': at != null && st != null && dtP != null ? 'yes' : 'no',
        });
      } else {
        Object.assign(base, {
          [weeklyMetricHeading('dtE')]: dtE,
          'Reconciliation': recon.status,
          'Record Status': statusCell,
        });
      }
      rows.push(base);
    }

    return xlsxResponse(
      mode === 'reliability' ? `Reliability W${week}` : `W${week}-${year}`,
      rows,
      mode === 'reliability'
        ? `reliability-${year}-W${String(week).padStart(2, '0')}.xlsx`
        : `weekly-records-${year}-W${String(week).padStart(2, '0')}.xlsx`,
    );
  } catch {
    return json({ success: false, error: 'Export failed' }, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
    if (!hasPermission(session, 'production_records.update')) {
      return json({ success: false, error: 'Forbidden — production_records.update required' }, 403);
    }

    const { searchParams } = new URL(request.url);
    const preview = searchParams.get('preview') === 'true';

    const form = await request.formData();
    const file = form.get('file') as File | null;
    const year = Number(form.get('year'));
    const week = Number(form.get('week'));
    if (!file || !validatePeriod(year, week)) {
      return json({ success: false, error: 'file, year and week are required' }, 400);
    }

    const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const parsed = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null });

    const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }
    const ctx = {
      session,
      accessiblePlantIds: plantScope.isSystemWide ? null : plantScope.plantId ? [plantScope.plantId] : plantScope.accessiblePlantIds,
    };

    // Machine lookup by assetTag
    const tags = parsed.map((r) => String(r['Machine Code'] ?? '').trim()).filter(Boolean);
    const assets = tags.length
      ? await db.asset.findMany({
          where: { assetTag: { in: tags }, ...(ctx.accessiblePlantIds === null ? {} : { plantId: { in: ctx.accessiblePlantIds } }) },
          select: { id: true, assetTag: true },
        })
      : [];
    const byTag = new Map(assets.map((a) => [a.assetTag, a]));

    // Existing records for the week → approved-record lock detection.
    const existingRecords = await db.weeklyMachineOperatingRecord.findMany({
      where: { year, week, assetId: { in: assets.map((a) => a.id) } },
      select: { assetId: true, status: true },
    });
    const statusByAsset = new Map(existingRecords.map((r) => [r.assetId, r.status]));

    const errors: { row: number; machine: string; kind: string; message: string }[] = [];
    const seenTags = new Set<string>();
    const valid: { assetId: string; at: number | null; st: number | null; dt: number | null; remarks: string | null }[] = [];
    let lockedCount = 0;

    parsed.forEach((r, i) => {
      const code = String(r['Machine Code'] ?? '').trim();
      const name = String(r['Machine Name'] ?? '').trim();
      const rowNum = i + 2; // +2: 1-based + header row

      if (!code) {
        errors.push({ row: rowNum, machine: name || '(blank)', kind: 'missing_code', message: 'Machine Code is required' });
        return;
      }
      if (seenTags.has(code)) {
        errors.push({ row: rowNum, machine: code, kind: 'duplicate', message: 'Duplicate machine row — machine appears more than once in this file' });
        return;
      }
      seenTags.add(code);

      const asset = byTag.get(code);
      if (!asset) {
        errors.push({ row: rowNum, machine: code, kind: 'unknown_machine', message: 'Machine not found in the asset register' });
        return;
      }

      const status = statusByAsset.get(asset.id);
      if (status && ['approved', 'reconciled'].includes(status)) {
        lockedCount += 1;
        errors.push({
          row: rowNum, machine: code, kind: 'approved_record',
          message: `Record is ${status} — import cannot modify it; submit an audited correction request instead`,
        });
        return;
      }

      const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
      const at = num(readWeeklyInputCell(r, 'at'));
      const st = num(readWeeklyInputCell(r, 'st'));
      const dt = num(readWeeklyInputCell(r, 'dtP'));
      if ([at, st, dt].some((v) => v != null && !Number.isFinite(v))) {
        errors.push({ row: rowNum, machine: code, kind: 'invalid_value', message: 'Non-numeric time value' });
        return;
      }
      const failures = validateWeeklyRecord({ at, st, dt });
      if (failures.length > 0) {
        failures.forEach((f) => errors.push({ row: rowNum, machine: code, kind: `invalid:${f.field}`, message: f.message }));
        return;
      }
      valid.push({ assetId: asset.id, at, st, dt, remarks: r['Remarks'] != null ? String(r['Remarks']) : null });
    });

    // PREVIEW: report everything, write NOTHING.
    if (preview) {
      return json({
        success: true,
        data: {
          preview: true,
          totalRows: parsed.length,
          validRows: valid.length,
          errorRows: errors.length,
          duplicateMachines: errors.filter((e) => e.kind === 'duplicate').length,
          unknownMachines: errors.filter((e) => e.kind === 'unknown_machine').length,
          approvedLocked: lockedCount,
          invalidValues: errors.filter((e) => e.kind.startsWith('invalid')).length,
          errors: errors.slice(0, 100),
          validSample: valid.slice(0, 10).map((v) => ({
            assetId: v.assetId, at: v.at, st: v.st, dt: v.dt, remarks: v.remarks,
          })),
        },
      });
    }

    // COMMIT: rows go through the shared write service (as drafts).
    let imported = 0;
    const commitErrors: { assetId: string; error: string }[] = [];
    for (const v of valid) {
      const r = await writeWeeklyRecord(ctx, { assetId: v.assetId, year, week, action: 'save' }, {
        at: v.at, st: v.st, dt: v.dt, remarks: v.remarks ?? undefined,
      });
      if (r.ok) imported += 1;
      else commitErrors.push({ assetId: v.assetId, error: r.failure.code });
    }

    return json({
      success: true,
      data: {
        preview: false,
        imported,
        total: parsed.length,
        skipped: errors.length,
        commitErrors,
        errors: errors.slice(0, 100),
      },
    });
  } catch {
    return json({ success: false, error: 'Import failed' }, 500);
  }
}
