import { weeklyMetricHeading } from '@/lib/weekly-reporting-labels';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasPermission } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { validatePeriod } from '@/services/weeklyRecordWrite.service';
import { buildPeriodAnalytics } from '@/lib/period-analytics';
import { weekBounds, isoWeekOf } from '@/lib/weekly-record-validation';
import { computeMachineDowntimeInPeriod } from '@/lib/period-analytics';

/**
 * Print-friendly weekly report (P1.10/§10): self-contained HTML optimized
 * for print-to-PDF (plain stylesheet, explicit page breaks, period/units/
 * data-source/completeness/discrepancy identification on every page).
 */

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

/**
 * Release blocker D — escape user-controlled values rendered into HTML.
 * Group keys (machine tags / department / line names) and the report
 * generator name are user-controlled; never interpolate them raw.
 */
function esc(v: string | null | undefined): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function GET(request: NextRequest) {
  const session = getSession(request);
  if (!session) return json({ success: false, error: 'Not authenticated' }, 401);
  if (!hasPermission(session, 'production_records.view')) {
    return json({ success: false, error: 'Forbidden — production_records.view required' }, 403);
  }

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year'));
  const week = Number(searchParams.get('week'));
  if (!validatePeriod(year, week)) return json({ success: false, error: 'Invalid period' }, 400);

  const { weekStartDate, weekEndDate } = weekBounds(year, week);
  const until = new Date(weekStartDate.getTime() + 7 * 86400000);
  const plantScope = await getPlantScope(request, session);
    // Release blocker D — fail-closed: an explicit request for a plant the
    // actor cannot access is DENIED outright (never silently broadened).
    if (plantScope?.denyAccess) {
      return json({ success: false, error: 'Access denied to the requested plant' }, 403);
    }

  const where: Record<string, unknown> = { isActive: true };
  if (plantScope?.plantId) where.plantId = plantScope.plantId;
  else if (!plantScope.isSystemWide) where.plantId = { in: plantScope.accessiblePlantIds ?? [] };

  const [machines, records, outages] = await Promise.all([
    db.asset.findMany({ where, select: { id: true, assetTag: true, name: true, plantId: true, departmentId: true, productionLineId: true } }),
    db.weeklyMachineOperatingRecord.findMany({ where: { year, week, ...(where.plantId ? { plantId: where.plantId as string | {in: string[]} } : {}) } }),
    db.machineOutageEvent.findMany({
      where: {
        assetId: { in: (await db.asset.findMany({ where, select: { id: true } })).map((a) => a.id) },
        occurredAt: { lt: until },
        OR: [{ restoredAt: null }, { restoredAt: { gte: weekStartDate } }],
      },
      select: { assetId: true, occurredAt: true, restoredAt: true, isPlanned: true, operationalRepair: true, failureClassified: true },
    }),
  ]);

  const eng = computeMachineDowntimeInPeriod(outages, { since: weekStartDate, until }, new Date()); // asOf cutoff (blocker B)
  const analytics = buildPeriodAnalytics({
    period: { since: weekStartDate, until },
    expectedMachines: machines.map((m) => ({
      assetId: m.id, plantId: m.plantId, departmentId: m.departmentId,
      productionLineId: m.productionLineId, assetTag: m.assetTag,
    })),
    outages,
    records: records.map((r) => ({
      assetId: r.assetId, plantId: r.plantId, departmentId: r.departmentId,
      productionLineId: r.productionLineId, year: r.year, week: r.week,
      at: r.availableMinutes, st: r.totalStoppageMinutes, dtP: r.productionRepairDowntimeMinutes,
      status: r.status,
      engineeringDowntimeMinutes: eng.get(r.assetId)?.downtimeMinutes ?? 0,
      engineeringFailures: eng.get(r.assetId)?.failureCount ?? 0,
      provisional: eng.get(r.assetId)?.hasOpenOutage ?? false,
    })),
    groupBy: 'machine',
  });

  const { fleet, completion, grouped } = analytics;
  const na = (v: number | null, digits = 2) => (v == null ? 'N/A' : v.toFixed(digits));
  const date = new Date().toISOString().slice(0, 10);

  // Release blocker D — NO silent truncation: every group row is rendered.
  // A 2,000+ machine register produces a long (multi-page) report, which is
  // the correct print behavior; nothing is silently omitted.
  const rowsHtml = grouped
    .map((g) => `<tr><td>${esc(g.group)}</td><td class="n">${g.atTotal ?? 0}</td><td class="n">${g.stTotal ?? 0}</td><td class="n">${g.otTotal ?? 0}</td><td class="n">${g.dtPTotal ?? 0}</td><td class="n">${g.dtETotal ?? 0}</td><td class="n">${g.nfTotal ?? 0}</td><td class="n">${g.mtbf != null ? g.mtbf.toFixed(0) : 'N/A'}</td><td class="n">${g.mttr != null ? g.mttr.toFixed(0) : 'N/A'}</td><td class="n">${na(g.availabilityPct)}</td><td class="n">${na(g.failureRatePer100OpMinutes, 4)}</td><td class="n">${na(g.utilizationPct)}</td><td class="n">${g.outstandingDiscrepancies}</td><td>${g.incomplete > 0 ? 'incomplete' : 'complete'}</td></tr>`)
    .join('\n');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Weekly machine operating report ${year}-W${String(week).padStart(2, '0')}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font: 10px/1.35 "Segoe UI", Arial, sans-serif; color: #111; margin: 0; }
  h1 { font-size: 15px; margin: 0 0 2px; }
  .meta { font-size: 9px; color: #444; margin-bottom: 6px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 0.5pt solid #999; padding: 2px 4px; }
  th { background: #eee; text-align: left; font-size: 9px; }
  td.n { text-align: right; font-variant-numeric: tabular-nums; }
  .kpi { display: flex; gap: 10px; flex-wrap: wrap; margin: 6px 0 10px; }
  .kpi div { border: 0.5pt solid #999; padding: 3px 8px; font-size: 9px; }
  .kpi b { display: block; font-size: 12px; }
  footer { font-size: 8px; color: #555; margin-top: 8px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style></head><body>
<h1>Weekly Machine Operating & Reliability Report — ${year}-W${String(week).padStart(2, '0')}</h1>
<div class="meta">
  Reporting period: ${weekStartDate.toISOString().slice(0, 10)} → ${weekEndDate.toISOString().slice(0, 10)} (ISO week, Mon–Sun) ·
  Units: minutes (canonical) · Failure rate: failures per 100 operating minutes ·
  Data sources: production records: Total Available Time (AT), Total Stoppages (ST), Production Downtime (DT-P); engineering outage events: authoritative Engineering Downtime (DT-E) ·
  Generated ${date} by ${esc(session.fullName)} · Timezone Africa/Accra
</div>
<div class="kpi">
  <div>${weeklyMetricHeading('at')}<b>${fleet.atTotal ?? 0}</b></div>
  <div>${weeklyMetricHeading('st')}<b>${fleet.stTotal ?? 0}</b></div>
  <div>${weeklyMetricHeading('ot')}<b>${fleet.otTotal ?? 0}</b></div>
  <div>${weeklyMetricHeading('dtP')}<b>${fleet.dtPTotal ?? 0}</b></div>
  <div>${weeklyMetricHeading('dtE')}<b>${fleet.dtETotal ?? 0}</b></div>
  <div>${weeklyMetricHeading('nf')}<b>${fleet.nfTotal ?? 0}</b></div>
  <div>${weeklyMetricHeading('mtbf')}<b>${fleet.mtbf != null ? fleet.mtbf.toFixed(0) : 'N/A'}</b></div>
  <div>${weeklyMetricHeading('mttr')}<b>${fleet.mttr != null ? fleet.mttr.toFixed(0) : 'N/A'}</b></div>
  <div>${weeklyMetricHeading('avail')}<b>${na(fleet.availabilityPct)}%</b></div>
  <div>${weeklyMetricHeading('util')}<b>${na(fleet.utilizationPct)}%</b></div>
</div>
<div class="meta"><b>Submission progress:</b> expected ${completion.expected} · submitted ${completion.submitted} · approved ${completion.approved} · incomplete ${completion.incomplete} · outstanding ${completion.outstanding} · unresolved discrepancies ${grouped.reduce((s, g) => s + g.outstandingDiscrepancies, 0)} · engineering data provisional where an outage is still open</div>
<table><thead><tr>
  <th>Machine</th><th>${weeklyMetricHeading('at')}</th><th>${weeklyMetricHeading('st')}</th><th>${weeklyMetricHeading('ot')}</th><th>${weeklyMetricHeading('dtP')}</th><th>${weeklyMetricHeading('dtE')}</th><th>${weeklyMetricHeading('nf')}</th><th>${weeklyMetricHeading('mtbf')}</th><th>${weeklyMetricHeading('mttr')}</th><th>${weeklyMetricHeading('avail')}</th><th>${weeklyMetricHeading('failRate')}</th><th>${weeklyMetricHeading('util')}</th><th>Discr.</th><th>Record</th>
</tr></thead><tbody>
${rowsHtml}
</tbody></table>
<footer>
  ${grouped.length} machine row(s) rendered in full — no records silently omitted.
  Aggregation rule: a machine-week contributes to this report iff its ISO week start falls within the reporting period. Ratios are computed from underlying totals (MTBF = ΣOT/ΣNF, MTTR = ΣDT-E/ΣNF), never averaged from machine percentages. N/A indicates not applicable (e.g. zero failures) or incomplete records; missing production entries are never treated as zero. Engineering downtime is authoritative for MTTR.
</footer>
</body></html>`;

  return new NextResponse(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
