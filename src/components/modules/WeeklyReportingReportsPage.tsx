'use client';

/**
 * P2 — Machine performance REPORT PAGE (weekly / monthly / quarterly /
 * annual), not merely a backend endpoint. Consolidated by machine, line,
 * department and site; ratios from underlying totals; explicit period,
 * units, data source, incomplete records and unresolved discrepancies;
 * Excel + print-friendly outputs; drill-down to the weekly records table.
 */

import { WEEKLY_METRIC_LABELS, weeklyMetricHeading } from '@/lib/weekly-reporting-labels';
import React, { useEffect, useMemo, useState } from 'react';
import { api, getAuthHeaders } from '@/lib/api';
import { createReportFilters, reportFilterQuery, type ReportFilters } from '@/lib/weekly-report-filters';
import { WeeklyReportFilterToolbar, type ReportMachineOption } from './WeeklyReportFilterToolbar';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, AlertCircle, Download, FileText, Table2 } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';

interface AnalyticsData {
  period: { kind: string; label: string; since: string; until: string };
  units: string;
  filterOptions?: { machines: ReportMachineOption[] };
  attributionRule: string;
  fleet: Record<string, number | null>;
  completion: { expected: number; submitted: number; approved: number; incomplete: number; outstanding: number };
  unresolvedDiscrepancies: number;
  hasProvisionalEngineeringData: boolean;
  groups: {
    group: string; label?: string; machines: number;
    atTotal: number; stTotal: number; otTotal: number; dtPTotal: number; dtETotal: number; nfTotal: number;
    mtbf: number | null; mttr: number | null; availabilityPct: number | null;
    failureRatePer100OpMinutes: number | null; utilizationPct: number | null;
    incomplete: number; outstandingDiscrepancies: number; provisional: boolean;
  }[];
  downtimeRanking: { assetId: string; assetTag: string; dtE: number; nf: number; provisional: boolean }[];
}

const na = (v: number | null | undefined, digits = 2) => (v == null ? 'N/A' : v.toFixed(digits));

export function WeeklyReportingReportsPage() {
  const [draft, setDraft] = useState<ReportFilters>(createReportFilters);
  const [applied, setApplied] = useState<ReportFilters>(draft);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [machines, setMachines] = useState<ReportMachineOption[]>([]);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const [loadedPlant, setLoadedPlant] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [print, setPrint] = useState<{ url: string; query: string } | null>(null);
  const [reload, setReload] = useState(0);
  const query = useMemo(() => reportFilterQuery(applied).toString(), [applied]);
  const groupBy = applied.groupBy;
  const dirty = useMemo(() => {
    try { return reportFilterQuery(draft).toString() !== query; } catch { return true; }
  }, [draft, query]);

  useEffect(() => {
    const controller = new AbortController();
    const plant = getAuthHeaders()['x-plant-id'] ?? '';
    let active = true;
    setLoading(true);
    setLoadedQuery(null);
    setError(null);
    setExportError(null);
    api.get<AnalyticsData>(`/api/production-records/analytics?${query}&includeFilterOptions=1`, {
      signal: controller.signal,
    }).then(res => {
      if (!active) return;
      if (res.success && res.data) {
        setData(res.data);
        setMachines(res.data.filterOptions?.machines ?? []);
        setLoadedQuery(query);
        setLoadedPlant(plant);
      } else {
        setData(null);
        setError(res.error ?? 'Report unavailable');
      }
    }).catch(() => {
      if (active) { setData(null); setError('Report request failed'); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [query, reload]);

  useEffect(() => () => { if (print) URL.revokeObjectURL(print.url); }, [print]);

  function applyFilters() {
    try {
      reportFilterQuery(draft);
      setFilterError(null);
      setPrint(null);
      setApplied(draft);
      if (!dirty) setReload(n => n + 1);
    } catch (e) {
      setFilterError(e instanceof Error ? e.message : 'Check your report filters.');
    }
  }
  function resetFilters() {
    const reset = createReportFilters();
    setDraft(reset);
    setApplied(reset);
    setFilterError(null);
    setPrint(null);
    setReload(n => n + 1);
  }
  async function exportReport(format: 'xlsx' | 'pdf') {
    if (dirty || loadedQuery !== query || loading || error || exporting) return;
    if ((getAuthHeaders()['x-plant-id'] ?? '') !== loadedPlant) {
      setExportError('The active site changed. Apply filters again before exporting.');
      return;
    }
    setExportError(null);
    setExporting(true);
    const params = new URLSearchParams(query);
    params.set('format', format);
    try {
      // Keep the same bearer and global plant context as the on-screen request.
      const response = await api.getRaw(`/api/production-records/analytics/export?${params}`);
      if (!response.ok) throw new Error(`Export unavailable (HTTP ${response.status}).`);
      const mime = response.headers.get('Content-Type') ?? '';
      if (!(format === 'xlsx' ? mime.includes('spreadsheetml') : mime.includes('application/pdf'))) {
        throw new Error('An unexpected export file was returned.');
      }
      const url = URL.createObjectURL(await response.blob());
      if (format === 'xlsx') {
        const link = document.createElement('a');
        link.href = url;
        link.download = `machine-performance-${(data?.period.label ?? 'report').replace(/[^A-Za-z0-9_-]+/g, '-')}.xlsx`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      } else {
        setPrint({ url, query });
      }
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Could not export report.');
    } finally {
      setExporting(false);
    }
  }

  const chartData = useMemo(
    () => (data?.groups ?? []).slice(0, 10).map((g) => ({ group: g.label ?? g.group, dtE: g.dtETotal, ot: g.otTotal })),
    [data],
  );

  const f = data?.fleet;

  return (
    <div className="p-4 space-y-3 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-base font-semibold">Machine Performance Reports</h1>
        <div className="ml-auto flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" className="h-8 px-2 text-xs" disabled={dirty || loading || Boolean(error) || loadedQuery !== query || exporting} onClick={() => void exportReport('xlsx')}>
            <Download className="h-3.5 w-3.5 mr-1" /> Excel
          </Button>
          <Button variant="outline" size="sm" className="h-8 px-2 text-xs" disabled={dirty || loading || Boolean(error) || loadedQuery !== query || exporting} onClick={() => void exportReport('pdf')}>
            <FileText className="h-3.5 w-3.5 mr-1" /> Print / PDF
          </Button>
          {print?.query === query && loadedQuery === query && !dirty && !error && !loading && (
            <a className="rounded-md border px-2 py-1.5 text-xs underline" href={print.url} target="_blank" rel="noopener noreferrer">Open printable PDF</a>
          )}
        </div>
      </div>
      <WeeklyReportFilterToolbar value={draft} change={v => { setDraft(v); setFilterError(null); }} machines={machines}
        machinesState={loading ? 'loading' : error ? 'unavailable' : 'ready'} apply={applyFilters} reset={resetFilters} dirty={dirty} error={filterError} />
      {exportError && <p className="text-xs text-destructive" role="alert">{exportError}</p>}

      {loadedQuery === query && !loading && data && (
        <p className="text-xs text-muted-foreground">
          Period <b>{data.period.label}</b> ({data.period.since.slice(0, 10)} → {new Date(Date.parse(data.period.until) - 1).toISOString().slice(0, 10)}) ·
          units minutes · failure rate per 100 operating minutes ·
          sources: production records + engineering outage events ·
          attribution: {data.attributionRule}
          {data.hasProvisionalEngineeringData && ' · ⚠ provisional engineering data (open outage)'}
        </p>
      )}

      {loading && <div className="flex items-center gap-2 text-xs text-muted-foreground py-8"><Loader2 className="h-4 w-4 animate-spin" /> Computing report…</div>}

      {error && (
        <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4" /> {error}
          <Button variant="outline" size="sm" className="h-6 ml-auto text-xs" onClick={() => setReload(n => n + 1)}>Retry</Button>
        </div>
      )}

      {loadedQuery === query && !loading && !error && data && f && (
        <>
          <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,148px),1fr))]">
            {[
              [weeklyMetricHeading('at'), na(f.atTotal as number, 0)], [weeklyMetricHeading('st'), na(f.stTotal as number, 0)],
              [weeklyMetricHeading('ot'), na(f.otTotal as number, 0)], [weeklyMetricHeading('dtP'), na(f.dtPTotal as number, 0)],
              [weeklyMetricHeading('dtE'), na(f.dtETotal as number, 0)], [weeklyMetricHeading('nf'), na(f.nfTotal as number, 0)],
              [weeklyMetricHeading('mtbf'), na(f.mtbf as number, 0)], [weeklyMetricHeading('mttr'), na(f.mttr as number, 0)],
              [weeklyMetricHeading('avail'), na(f.availabilityPct as number)], [weeklyMetricHeading('util'), na(f.utilizationPct as number)],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border bg-background px-2.5 py-2">
                <p className="text-[10px] text-muted-foreground whitespace-normal leading-tight">{label}</p>
                <p className="text-sm font-semibold tabular-nums">{value}</p>
              </div>
            ))}
            <div className="rounded-lg border bg-background px-2.5 py-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Submission</p>
              <p className="text-sm font-semibold tabular-nums">{data.completion.submitted}/{data.completion.expected}</p>
            </div>
            <div className="rounded-lg border bg-background px-2.5 py-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Discrepancies</p>
              <p className="text-sm font-semibold tabular-nums text-destructive">{data.unresolvedDiscrepancies}</p>
            </div>
          </div>

          <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))]">
            <Card className="border">
              <CardHeader className="py-2 px-3"><CardTitle className="text-xs">Engineering Downtime (DT-E) by {groupBy} (min)</CardTitle></CardHeader>
              <CardContent className="px-2 pb-2">
                {chartData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={180}>
                    <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                      <XAxis dataKey="group" tick={{ fontSize: 10 }} interval={0} angle={-25} textAnchor="end" height={48} />
                      <YAxis tick={{ fontSize: 10 }} width={34} />
                      <Tooltip contentStyle={{ fontSize: 11 }} />
                      <Bar dataKey="dtE" name={WEEKLY_METRIC_LABELS.dtE.label + " (min)"} fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : <p className="text-xs text-muted-foreground py-12 text-center">No data in this period.</p>}
              </CardContent>
            </Card>
            <Card className="border">
              <CardHeader className="py-2 px-3"><CardTitle className="text-xs">Top machine Engineering Downtime (DT-E) (min)</CardTitle></CardHeader>
              <CardContent className="px-3 pb-2">
                <ol className="text-xs space-y-1">
                  {data.downtimeRanking.slice(0, 8).map((m, i) => (
                    <li key={m.assetId} className="flex justify-between gap-2">
                      <span className="truncate"><span className="text-muted-foreground tabular-nums mr-1">{i + 1}.</span>{m.assetTag}{m.provisional ? '*' : ''}</span>
                      <span className="tabular-nums">{m.dtE} · {m.nf} fail.</span>
                    </li>
                  ))}
                  {data.downtimeRanking.length === 0 && <li className="text-muted-foreground">No downtime recorded.</li>}
                </ol>
              </CardContent>
            </Card>
          </div>

          <Card className="border">
            <CardHeader className="py-2 px-3 flex items-center gap-2">
              <CardTitle className="text-xs">Consolidated by {groupBy}</CardTitle>
              <Badge variant="destructive" className="text-[10px] h-5 ml-auto">{data.completion.incomplete} incomplete</Badge>
              <Badge variant="outline" className="text-[10px] h-5">{data.unresolvedDiscrepancies} discrepancies</Badge>
            </CardHeader>
            <CardContent className="px-2 pb-3 overflow-x-auto">
              <table className="text-xs w-full" style={{ borderCollapse: 'collapse' }}>
                <thead>
                  <tr className="text-left">
                    {['Group', 'Machine-weeks', weeklyMetricHeading('at'), weeklyMetricHeading('st'), weeklyMetricHeading('ot'), weeklyMetricHeading('dtP'), weeklyMetricHeading('dtE'), weeklyMetricHeading('nf'), weeklyMetricHeading('mtbf'), weeklyMetricHeading('mttr'), weeklyMetricHeading('avail'), weeklyMetricHeading('failRate'), weeklyMetricHeading('util'), 'Discrepancies'].map((h) => (
                      <th key={h} className="border-b px-2 py-1 font-medium whitespace-normal min-w-[100px] align-bottom leading-tight">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.groups.map((g) => (
                    <tr key={g.group} className="hover:bg-muted/40">
                      <td className="border-b px-2 py-1">{g.label ?? g.group}</td>
                      <td className="border-b px-2 py-1 text-right tabular-nums">{g.machines}</td>
                      {['atTotal', 'stTotal', 'otTotal', 'dtPTotal', 'dtETotal', 'nfTotal'].map((k) => (
                        <td key={k} className="border-b px-2 py-1 text-right tabular-nums">{na(g[k] as number, 0)}</td>
                      ))}
                      <td className="border-b px-2 py-1 text-right tabular-nums">{na(g.mtbf, 0)}</td>
                      <td className="border-b px-2 py-1 text-right tabular-nums">{na(g.mttr, 0)}</td>
                      <td className="border-b px-2 py-1 text-right tabular-nums">{na(g.availabilityPct)}</td>
                      <td className="border-b px-2 py-1 text-right tabular-nums">{na(g.failureRatePer100OpMinutes, 4)}</td>
                      <td className="border-b px-2 py-1 text-right tabular-nums">{na(g.utilizationPct)}</td>
                      <td className="border-b px-2 py-1 text-right tabular-nums text-destructive">{g.outstandingDiscrepancies}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[10px] text-muted-foreground mt-2">
                Aggregated from underlying totals (MTBF = ΣOT/ΣNF, MTTR = ΣDT-E/ΣNF) — never averages of machine percentages ·
                N/A = not applicable or incomplete · engineering downtime authoritative for MTTR.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export default WeeklyReportingReportsPage;
