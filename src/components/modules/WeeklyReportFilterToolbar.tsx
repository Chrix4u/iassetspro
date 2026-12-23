'use client';

import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { isoWeeksInYear, weekBounds } from '@/lib/weekly-record-validation';
import type { ReportFilters, ReportGroup, ReportPeriod } from '@/lib/weekly-report-filters';

export interface ReportMachineOption {
  id: string; assetTag: string; name: string; plantId: string; plantName: string;
  departmentId: string | null; departmentName: string | null; area: string | null;
}

const groupLabels: Record<ReportGroup, string> = { machine: 'Machine', line: 'Area / line', department: 'Department', site: 'Site' };
const periodLabels: Record<ReportPeriod, string> = { week: 'Weekly', month: 'Monthly', quarter: 'Quarterly', year: 'Yearly', custom: 'Custom dates' };
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const field = 'block w-full min-w-0 h-9 rounded-md border bg-background px-2 text-sm';
const day = (d: Date) => d.toISOString().slice(0, 10);
function distinct(values: [string, string][]) {
  return [...new Map(values.filter(([id]) => id)).entries()].sort((a, b) => a[1].localeCompare(b[1]));
}
export function WeeklyReportFilterToolbar({ value, change, machines, machinesState, apply, reset, dirty, error }:{
  value: ReportFilters; change: (value: ReportFilters) => void; machines: ReportMachineOption[]; machinesState: 'loading' | 'ready' | 'unavailable';
  apply: () => void; reset: () => void; dirty: boolean; error: string | null;
}) {
  const [search, setSearch] = useState('');
  const [showMachines, setShowMachines] = useState(false);
  const machinePanelId = useId();
  const patch = (next: Partial<ReportFilters>) => change({ ...value, ...next });
  const byPlant = useMemo(() => machines.filter(m => !value.plantId || m.plantId === value.plantId), [machines, value.plantId]);
  const byDepartment = useMemo(() => byPlant.filter(m => !value.departmentId || m.departmentId === value.departmentId), [byPlant, value.departmentId]);
  const matching = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return byDepartment.filter(m => (!value.area || m.area === value.area) && (!q || (m.assetTag + ' ' + m.name).toLocaleLowerCase().includes(q)));
  }, [byDepartment, search, value.area]);
  const plants = distinct(machines.map(m => [m.plantId, m.plantName || 'Unnamed site']));
  const departments = distinct(byPlant.map(m => [m.departmentId || '', m.departmentName || 'Unnamed department']));
  const areas = distinct(byDepartment.map(m => [m.area || '', m.area || '']));
  const newestYear = Math.min(2100, Math.max(value.year, new Date().getUTCFullYear() + 1));
  const weekCount = Number.isInteger(value.year) && value.year >= 2000 && value.year <= 2100 ? isoWeeksInYear(value.year) : 0;
  function narrow(next: Pick<ReportFilters, 'plantId' | 'departmentId' | 'area'>) {
    const eligible = new Set(machines.filter(m => (!next.plantId || m.plantId === next.plantId) &&
      (!next.departmentId || m.departmentId === next.departmentId) && (!next.area || m.area === next.area)).map(m => m.id));
    patch({ ...next, assetIds: value.assetIds.filter(id => eligible.has(id)) });
  }
  const options = (items: [string, string][]) => items.map(([id, label]) => <option key={id} value={id}>{label}</option>);
  return <form onSubmit={e => { e.preventDefault(); apply(); }} className="rounded-lg border bg-card p-3 space-y-3" aria-label="Machine performance report filters">
    <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,148px),1fr))]">
      <label className="text-xs">Reporting period<select className={field} value={value.period} onChange={e => patch({ period: e.target.value as ReportPeriod })}>{Object.entries(periodLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {value.period !== 'custom' && <label className="text-xs">Year<select className={field} value={value.year} onChange={e => {
        const year = Number(e.target.value);
        patch({ year, week: Math.min(value.week, isoWeeksInYear(year)) });
      }}>{Array.from({ length: newestYear - 1999 }, (_, i) => {
        const year = newestYear - i;
        return <option key={year} value={year}>{year}</option>;
      })}</select></label>}
      {value.period === 'week' && <label className="text-xs">Week<select className={field} value={value.week} onChange={e => patch({ week: Number(e.target.value) })}>
        {Array.from({ length: weekCount }, (_, i) => { const bounds = weekBounds(value.year, i + 1); return <option key={i + 1} value={i + 1}>W{String(i + 1).padStart(2, '0')} ({day(bounds.weekStartDate)} – {day(bounds.weekEndDate)})</option>; })}
      </select></label>}
      {value.period === 'month' && <label className="text-xs">Month<select className={field} value={value.month} onChange={e => patch({ month: Number(e.target.value) })}>{months.map((label, i) => <option key={label} value={i + 1}>{label}</option>)}</select></label>}
      {value.period === 'quarter' && <label className="text-xs">Quarter<select className={field} value={value.quarter} onChange={e => patch({ quarter: Number(e.target.value) })}>{[1, 2, 3, 4].map(q => <option key={q} value={q}>Q{q}</option>)}</select></label>}
      {value.period === 'custom' && <><label className="text-xs">Start date<input className={field} type="date" required value={value.since} onChange={e => patch({ since: e.target.value })} /></label><label className="text-xs">End date (inclusive)<input className={field} type="date" required min={value.since || undefined} value={value.until} onChange={e => patch({ until: e.target.value })} /></label></>}
      <label className="text-xs">Consolidate by<select className={field} value={value.groupBy} onChange={e => patch({ groupBy: e.target.value as ReportGroup })}>{Object.entries(groupLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="text-xs">Site<select className={field} value={value.plantId} onChange={e => narrow({ plantId: e.target.value, departmentId: '', area: '' })}><option value="">All accessible sites</option>{options(plants)}</select></label>
      <label className="text-xs">Department<select className={field} value={value.departmentId} onChange={e => narrow({ plantId: value.plantId, departmentId: e.target.value, area: '' })}><option value="">All departments</option>{options(departments)}</select></label>
      <label className="text-xs">Area / line<select className={field} value={value.area} onChange={e => narrow({ plantId: value.plantId, departmentId: value.departmentId, area: e.target.value })}><option value="">All areas / lines</option>{options(areas)}</select></label>
    </div>
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center" role="group" aria-label="Machine filter and report actions">
      <Button type="button" size="sm" variant="outline" className="h-9 shrink-0 justify-start gap-1.5"
        aria-expanded={showMachines} aria-controls={machinePanelId} onClick={() => setShowMachines(open => !open)}>
        Machine name or code <span className="text-muted-foreground">· {value.assetIds.length ? `${value.assetIds.length} selected` : 'All machines'}</span>
      </Button>
      <label className="min-w-0 flex-1"><span className="sr-only">Search machine name or code</span>
        <input className={field} type="search" value={search} placeholder="Search machine name or code" aria-controls={machinePanelId}
          onFocus={() => setShowMachines(true)} onChange={e => { setSearch(e.target.value); setShowMachines(true); }}
          onKeyDown={e => { if (e.key === 'Escape') setShowMachines(false); }} />
      </label>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button size="sm" type="submit" className="h-9">Apply filters</Button>
        <Button size="sm" variant="outline" type="button" className="h-9"
          onClick={() => { setSearch(''); setShowMachines(false); reset(); }}>Reset filters</Button>
      </div>
    </div>
    <div id={machinePanelId} hidden={!showMachines} className="rounded-md border p-2">
      <div className="grid max-h-44 gap-1 overflow-y-auto sm:grid-cols-2" role="group" aria-label="Select machines">
        {machinesState === 'ready' && matching.map(m => <label key={m.id} className="flex items-start gap-2 break-words text-sm">
          <input type="checkbox" className="mt-1 shrink-0" checked={value.assetIds.includes(m.id)} onChange={e => patch({ assetIds: e.target.checked ? [...value.assetIds, m.id] : value.assetIds.filter(id => id !== m.id) })} />
          <span className="min-w-0">{m.assetTag} · {m.name}</span>
        </label>)}
        {(machinesState !== 'ready' || !matching.length) && <p className="text-xs text-muted-foreground" role="status">
          {machinesState === 'loading' ? 'Loading machines…' : machinesState === 'unavailable' ? 'Machine choices unavailable. Retry the report.' :
            machines.length === 0 ? 'No active top-level machines are registered in the current site scope.' :
            'No machines match this search and location filters.'}
        </p>}
      </div>
      {!!value.assetIds.length && <Button type="button" variant="ghost" size="sm" onClick={() => patch({ assetIds: [] })}>Clear machine selection</Button>}
    </div>
    {dirty && <p className="text-xs text-muted-foreground">Apply filters to refresh the report and exports.</p>}
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
  </form>;
}
