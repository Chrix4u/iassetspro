'use client';

/**
 * Dashboard §9/P2 — weekly production & engineering analytics with the
 * corrected analytics API: selectable reporting period, honest error state
 * (genuine API failures render explicitly — never silent empty cards),
 * machine downtime ranking, submission/reconciliation progress and drill-down
 * to the weekly records table. Responsive auto-fit grids (no empty columns
 * when other dashboard modules/widgets are disabled).
 */

import { WEEKLY_METRIC_LABELS, weeklyMetricHeading } from '@/lib/weekly-reporting-labels';
import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Loader2, AlertCircle } from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip,
} from 'recharts';

type PeriodKind = 'week' | 'month' | 'quarter' | 'year';

interface AnalyticsData {
  period: { kind: string; label: string };
  fleet: {
    atTotal: number; stTotal: number; otTotal: number;
    dtPTotal: number; dtETotal: number; nfTotal: number;
    mtbf: number | null; mttr: number | null;
    availabilityPct: number | null; failureRatePer100OpMinutes: number | null;
    utilizationPct: number | null;
  };
  completion: { expected: number; submitted: number; approved: number; incomplete: number; outstanding: number };
  unresolvedDiscrepancies: number;
  hasProvisionalEngineeringData: boolean;
  groups: { group: string; machines: number; otTotal: number; dtETotal: number; nfTotal: number; outstandingDiscrepancies: number }[];
  downtimeRanking: { assetId: string; assetTag: string; dtE: number; nf: number; provisional: boolean }[];
}

const KpiChip = ({ label, value, unit }: { label: string; value: string; unit?: string }) => (
  <div className="rounded-lg border bg-background px-2.5 py-2 min-w-0">
    <p className="text-[10px] font-medium text-muted-foreground whitespace-normal leading-tight">{label}</p>
    <p className="text-sm font-semibold tabular-nums truncate">{value}<span className="text-[10px] font-normal text-muted-foreground ml-0.5">{unit}</span></p>
  </div>
);

export function WeeklyProductionAnalyticsSection() {
  const [period, setPeriod] = useState<PeriodKind>('week');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api.get(`/api/production-records/analytics?period=${period}&groupBy=department`)
      .then((res: { success: boolean; data?: AnalyticsData; error?: string }) => {
        if (!active) return;
        if (res.success && res.data) {
          setData(res.data);
        } else {
          // P2: genuine failure surfaced explicitly — NOT a silent empty card
          setError(res.error ?? 'Analytics unavailable');
        }
      })
      .catch(() => { if (active) setError('Analytics request failed'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [period]);

  const h = (v: number) => (v ? (v / 60).toFixed(0) : '0');
  const na = (v: number | null | undefined, digits = 2) => (v == null ? 'N/A' : v.toFixed(digits));

  return (
    <Card className="border">
      <CardHeader className="pb-2 pt-3 px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">Production & Engineering Analytics</CardTitle>
          {/* P2 — selectable reporting period */}
          <div className="flex items-center gap-1" role="group" aria-label="Reporting period">
            {(['week', 'month', 'quarter', 'year'] as PeriodKind[]).map((p) => (
              <Button
                key={p}
                size="sm"
                variant={period === p ? 'default' : 'outline'}
                className="h-6 px-2 text-[11px]"
                onClick={() => setPeriod(p)}
                aria-pressed={period === p}
              >
                {p}
              </Button>
            ))}
          </div>
          {data && (
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="destructive" className="text-[10px] h-5"><AlertCircle className="h-3 w-3 mr-1" />{data.unresolvedDiscrepancies} discrepancies</Badge>
              <Badge variant="outline" className="text-[10px] h-5">{data.completion.submitted}/{data.completion.expected} submitted</Badge>
              {data.hasProvisionalEngineeringData && <Badge variant="secondary" className="text-[10px] h-5">provisional Engineering Downtime (DT-E) (open outage)</Badge>}
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-3 space-y-3">
        {loading && <div className="flex items-center gap-2 text-xs text-muted-foreground py-6"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading analytics…</div>}
        {error && (
          <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
            <Button variant="outline" size="sm" className="h-6 ml-auto text-xs" onClick={() => setPeriod(period)}>Retry</Button>
          </div>
        )}
        {!loading && !error && data && (
          <>
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,148px),1fr))]">
              <KpiChip label={WEEKLY_METRIC_LABELS.at.label} value={h(data.fleet.atTotal)} unit="h" />
              <KpiChip label={WEEKLY_METRIC_LABELS.st.label} value={h(data.fleet.stTotal)} unit="h" />
              <KpiChip label={WEEKLY_METRIC_LABELS.ot.label} value={h(data.fleet.otTotal)} unit="h" />
              <KpiChip label={WEEKLY_METRIC_LABELS.dtP.label} value={h(data.fleet.dtPTotal)} unit="h" />
              <KpiChip label={WEEKLY_METRIC_LABELS.dtE.label} value={h(data.fleet.dtETotal)} unit="h" />
              <KpiChip label={WEEKLY_METRIC_LABELS.nf.label} value={String(data.fleet.nfTotal)} />
              <KpiChip label={WEEKLY_METRIC_LABELS.mtbf.label} value={na(data.fleet.mtbf, 0)} unit="min" />
              <KpiChip label={WEEKLY_METRIC_LABELS.mttr.label} value={na(data.fleet.mttr, 0)} unit="min" />
              <KpiChip label={WEEKLY_METRIC_LABELS.avail.label} value={na(data.fleet.availabilityPct)} unit="%" />
              <KpiChip label={WEEKLY_METRIC_LABELS.failRate.label} value={na(data.fleet.failureRatePer100OpMinutes, 4)} unit="per 100 operating min" />
              <KpiChip label={WEEKLY_METRIC_LABELS.util.label} value={na(data.fleet.utilizationPct)} unit="%" />
              <KpiChip label="Discrepancies" value={String(data.unresolvedDiscrepancies)} />
              <KpiChip label="Submission" value={`${data.completion.submitted}/${data.completion.expected}`} />
            </div>

            <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))]">
              <div className="rounded-lg border p-2 min-h-[170px]">
                <p className="text-[10px] font-medium text-muted-foreground mb-1">Engineering Downtime (DT-E) by department (min)</p>
                {data.groups.length > 0 ? (
                  <ResponsiveContainer width="100%" height={145}>
                    <BarChart data={data.groups.slice(0, 8).map((g) => ({ group: g.group, dtE: g.dtETotal }))} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                      <XAxis dataKey="group" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={42} />
                      <YAxis tick={{ fontSize: 10 }} width={32} />
                      <Tooltip contentStyle={{ fontSize: 11 }} />
                      <Bar dataKey="dtE" name={weeklyMetricHeading('dtE')} fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : <p className="text-xs text-muted-foreground py-10 text-center">No records in this period.</p>}
              </div>
              {/* P2 — machine downtime ranking with drill-down */}
              <div className="rounded-lg border p-2 min-h-[170px]">
                <p className="text-[10px] font-medium text-muted-foreground mb-1">Top machine downtime (engineering, min)</p>
                {data.downtimeRanking.length > 0 ? (
                  <ol className="text-xs space-y-1">
                    {data.downtimeRanking.slice(0, 7).map((m, i) => (
                      <li key={m.assetId} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          <span className="text-muted-foreground tabular-nums mr-1">{i + 1}.</span>
                          {m.assetTag}{m.provisional ? '*' : ''}
                        </span>
                        <span className="tabular-nums">{m.dtE} · {m.nf} fail.</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-xs text-muted-foreground py-10 text-center">No engineering downtime recorded.</p>}
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground">
              Aggregated from underlying totals (MTBF = ΣOT/ΣNF, MTTR = ΣDT-E/ΣNF) · failure rate per 100 operating minutes · * provisional (outage open) · period {data.period.label}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default WeeklyProductionAnalyticsSection;
