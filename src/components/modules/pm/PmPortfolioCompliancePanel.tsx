'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatUiDateTime } from '@/lib/date-display';
import { AlertCircle, Building2, Download, Factory, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import {
  buildPmPortfolioComplianceKpis,
  formatPmPortfolioDelay,
  formatPmPortfolioPercentage,
  takeTopPmPortfolioMachineRisks,
} from '@/lib/pm-portfolio-compliance-view';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { SearchableSelect, type SearchableOption } from '@/components/ui/searchable-select';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface PlantRecord {
  id: string;
  name: string;
  code: string;
}

interface DepartmentRecord {
  id: string;
  name: string;
  code: string;
}

interface PortfolioSummary {
  maturedCycles: number;
  completed: number;
  openOverdue: number;
  missed: number;
  completionCompliancePct: number | null;
  machinesWithMaturedCycles: number;
  machinesWithOpenOverdue: number;
}

interface DepartmentRisk {
  departmentId: string | null;
  departmentName: string;
  machineCount: number;
  maturedCycles: number;
  completed: number;
  openOverdue: number;
  missed: number;
  completionCompliancePct: number | null;
  oldestOpenOverdueMinutes: number | null;
}

interface MachineRisk {
  assetId: string;
  assetName: string;
  assetTag: string;
  departmentId: string | null;
  departmentName: string;
  maturedCycles: number;
  completed: number;
  openOverdue: number;
  missed: number;
  completionCompliancePct: number | null;
  oldestOpenOverdueMinutes: number | null;
}

interface OverdueCycle {
  identity: string;
  assetId: string;
  assetName: string;
  assetTag: string;
  departmentId: string | null;
  departmentName: string;
  taskNumber: number;
  description: string;
  pmType: string;
  maintenanceMode: string;
  dueAt: string;
  outcome: 'completed' | 'overdue_open' | 'missed';
  delayMinutes: number | null;
  workOrderNumber: string;
  workOrderStatus: string;
}

interface PortfolioResponse {
  window: { days: number; start: string; end: string };
  summary: PortfolioSummary;
  departments: DepartmentRisk[];
  machines: MachineRisk[];
  oldestOpenOverdue: OverdueCycle[];
}

function formatDateTime(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : formatUiDateTime(date);
}

function riskBadge(overdue: number, missed: number) {
  if (overdue > 0) {
    return <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300">{overdue} overdue</Badge>;
  }
  if (missed > 0) {
    return <Badge className="bg-red-100 text-red-700 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300">{missed} missed</Badge>;
  }
  return <Badge className="bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300">Clear</Badge>;
}

export function PmPortfolioCompliancePanel() {
  const [plantId, setPlantId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [windowDays, setWindowDays] = useState('30');
  const [plants, setPlants] = useState<PlantRecord[]>([]);
  const [departments, setDepartments] = useState<DepartmentRecord[]>([]);
  const [loadedReport, setLoadedReport] = useState<{ key: string; data: PortfolioResponse } | null>(null);
  const reportKey = JSON.stringify([plantId, departmentId, windowDays]);
  const data = loadedReport?.key === reportKey ? loadedReport.data : null;
  const loadSequence = useRef(0);
  const exportController = useRef<AbortController | null>(null);
  const [exporting, setExporting] = useState(false);
  const [loadingPlants, setLoadingPlants] = useState(true);
  const [loadingDepartments, setLoadingDepartments] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadPlants = async () => {
      setLoadingPlants(true);
      try {
        const response = await api.get<PlantRecord[]>('/api/plants');
        if (!response.success || !Array.isArray(response.data)) {
          throw new Error(response.error || 'Failed to load plants');
        }
        if (!active) return;
        const availablePlants = response.data;
        setPlants(availablePlants);
        setPlantId((current) => {
          if (current && availablePlants.some((plant) => plant.id === current)) return current;
          // Keep the report aligned with the active plant in the top navigation.
          // A user may still switch to another plant accessible to their account.
          const activePlant = typeof window !== 'undefined' ? window.localStorage.getItem('user_plant_id') : null;
          return availablePlants.find((plant) => plant.id === activePlant)?.id || availablePlants[0]?.id || '';
        });
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Failed to load plants');
      } finally {
        if (active) setLoadingPlants(false);
      }
    };
    void loadPlants();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setDepartmentId('');
    setDepartments([]);
    if (!plantId) return () => { active = false; };

    const loadDepartments = async () => {
      setLoadingDepartments(true);
      try {
        const response = await api.get<DepartmentRecord[]>(
          `/api/departments?plantId=${encodeURIComponent(plantId)}`,
          { headers: { 'x-plant-id': plantId } },
        );
        if (!response.success || !Array.isArray(response.data)) {
          throw new Error(response.error || 'Failed to load departments');
        }
        if (active) setDepartments(response.data);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Failed to load departments');
      } finally {
        if (active) setLoadingDepartments(false);
      }
    };
    void loadDepartments();
    return () => { active = false; };
  }, [plantId]);

  const loadPortfolio = useCallback(async () => {
    const sequence = ++loadSequence.current;
    if (!plantId) {
      setLoadedReport(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ plantId, windowDays });
      if (departmentId) params.set('departmentId', departmentId);
      // The global plant context can differ from the plant chosen in this report.
      // Scope this read to the chosen plant; the API still validates membership.
      const response = await api.get<PortfolioResponse>(
        `/api/pm-assignments/compliance/portfolio?${params.toString()}`,
        { headers: { 'x-plant-id': plantId } },
      );
      if (!response.success) throw new Error(response.error || 'Failed to load PM portfolio compliance');
      if (sequence === loadSequence.current) setLoadedReport(response.data ? { key: reportKey, data: response.data } : null);
    } catch (loadError) {
      if (sequence === loadSequence.current) {
        setLoadedReport(null);
        setError(loadError instanceof Error ? loadError.message : 'Failed to load PM portfolio compliance');
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [departmentId, plantId, windowDays, reportKey]);

  useEffect(() => {
    void loadPortfolio();
    return () => { loadSequence.current++; };
  }, [loadPortfolio]);

  useEffect(() => {
    setExporting(false);
    return () => { exportController.current?.abort(); exportController.current = null; };
  }, [reportKey]);

  const exportCsv = async () => {
    if (!data || loading || exporting || exportController.current) return;
    const controller = new AbortController();
    exportController.current = controller;
    setExporting(true);
    try {
      const params = new URLSearchParams({ plantId, windowDays, format: 'csv' });
      if (departmentId) params.set('departmentId', departmentId);
      const response = await api.getRaw(`/api/pm-assignments/compliance/portfolio?${params.toString()}`, {
        headers: { 'x-plant-id': plantId }, signal: controller.signal, cache: 'no-store', timeout: 120000,
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/csv')) throw new Error('Export could not be verified');
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const date = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `iassetspro-pm-compliance-${windowDays}d-${date}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (!controller.signal.aborted) toast.error('PM compliance export failed. Refresh the report and try again.');
    } finally {
      if (exportController.current === controller) { exportController.current = null; setExporting(false); }
    }
  };

  const plantOptions: SearchableOption[] = useMemo(() => plants.map((plant) => ({
    value: plant.id,
    label: `${plant.name} [${plant.code}]`,
  })), [plants]);

  const departmentOptions: SearchableOption[] = useMemo(() => departments.map((department) => ({
    value: department.id,
    label: `${department.name} [${department.code}]`,
  })), [departments]);

  const topMachines = data ? takeTopPmPortfolioMachineRisks(data.machines) : [];

  return (
    <Card className="border-0 shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Factory className="h-4 w-4 text-emerald-600" />Maintenance Completion by Plant & Department
            </CardTitle>
            <CardDescription>
              Review recorded, generated direct-PM task cycles whose due dates have passed. This report excludes tasks for which no work order was generated; task completion is not proof of verified work-order closeout or on-time completion.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void loadPortfolio()} disabled={!plantId || loading || exporting}>
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />Refresh
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void exportCsv()} disabled={!data || loading || exporting} aria-label="Export full PM compliance evidence CSV">
              {exporting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1.5 h-3.5 w-3.5" />}Export CSV
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_11rem]">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Plant</Label>
            <SearchableSelect
              value={plantId}
              onValueChange={(value) => { setDepartmentId(''); setDepartments([]); setPlantId(value); }}
              options={plantOptions}
              placeholder="Select plant..."
              searchPlaceholder="Search plants..."
              clearable={false}
              loading={loadingPlants}
              groupBy={false}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Department</Label>
            <SearchableSelect
              value={departmentId}
              onValueChange={setDepartmentId}
              options={departmentOptions}
              placeholder="All departments"
              searchPlaceholder="Search departments..."
              clearable
              loading={loadingDepartments}
              disabled={!plantId}
              groupBy={false}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">Reporting Window</Label>
            <Select value={windowDays} onValueChange={setWindowDays}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="30">30 days</SelectItem>
                <SelectItem value="90">90 days</SelectItem>
                <SelectItem value="180">180 days</SelectItem>
                <SelectItem value="365">365 days</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {!plantId && !loadingPlants ? (
          <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">No plant is available for this maintenance report.</div>
        ) : error ? (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div><p className="font-semibold">Maintenance completion report could not be loaded.</p><p className="mt-0.5 opacity-80">{error}</p></div>
          </div>
        ) : loading && !data ? (
          <div className="flex min-h-28 items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading maintenance completion report…</div>
        ) : data ? (
          <>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
              {buildPmPortfolioComplianceKpis(data.summary).map((kpi) => (
                <div key={kpi.key} className="rounded-lg border p-3">
                  <p className="text-[9px] uppercase text-muted-foreground">{kpi.label}</p>
                  <p className={`mt-1 text-lg font-bold ${kpi.key === 'overdue' ? 'text-amber-600' : kpi.key === 'missed' ? 'text-red-600' : kpi.key === 'completed' ? 'text-emerald-600' : ''}`}>{kpi.value}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/10 px-3 py-2 text-[10px] text-muted-foreground">
              <span>{formatDateTime(data.window.start)} → {formatDateTime(data.window.end)}</span>
              {loading && <span className="flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Refreshing…</span>}
            </div>

            <div className="grid min-w-0 gap-4 xl:grid-cols-2">
              <div className="min-w-0 overflow-hidden rounded-lg border">
                <div className="border-b px-3 py-2.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold"><Building2 className="h-3.5 w-3.5" />Departments with Overdue Maintenance</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">Departments with the most overdue or missed maintenance are shown first.</p>
                </div>
                <div className="space-y-2 p-2 sm:hidden" data-testid="pm-department-risk-mobile">
                  {data.departments.length === 0 ? <p className="p-3 text-xs text-muted-foreground">No generated PM task cycles matured in this period.</p> : data.departments.map((department) => (
                    <div key={department.departmentId || '__unassigned__'} className="min-w-0 rounded-md border p-3">
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{department.departmentName}</p>
                          <p className="text-xs text-muted-foreground">{department.maturedCycles} matured · {department.completed} completed</p></div>
                        {riskBadge(department.openOverdue, department.missed)}
                      </div>
                      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <div><dt className="text-muted-foreground">Machines</dt><dd className="font-semibold">{department.machineCount}</dd></div>
                        <div><dt className="text-muted-foreground">Compliance</dt><dd className="font-semibold">{formatPmPortfolioPercentage(department.completionCompliancePct)}</dd></div>
                        <div><dt className="text-muted-foreground">Oldest</dt><dd className="font-semibold">{formatPmPortfolioDelay(department.oldestOpenOverdueMinutes)}</dd></div>
                      </dl>
                      {department.missed > 0 && <p className="mt-1 text-xs text-red-600">{department.missed} missed</p>}
                    </div>
                  ))}
                </div>
                <div className="hidden max-w-full overflow-x-auto overscroll-x-contain sm:block">
                  <Table className="min-w-[600px]">
                    <TableHeader><TableRow><TableHead className="text-xs">Department</TableHead><TableHead className="text-xs">Machines</TableHead><TableHead className="text-xs">Compliance</TableHead><TableHead className="text-xs">Exposure</TableHead><TableHead className="text-xs">Oldest</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {data.departments.length === 0 ? (
                        <TableRow><TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">No generated PM task cycles matured in this period.</TableCell></TableRow>
                      ) : data.departments.map((department) => (
                        <TableRow key={department.departmentId || '__unassigned__'}>
                          <TableCell><p className="text-xs font-medium">{department.departmentName}</p><p className="text-[9px] text-muted-foreground">{department.maturedCycles} matured · {department.completed} completed</p></TableCell>
                          <TableCell className="text-xs">{department.machineCount}</TableCell>
                          <TableCell className="text-xs font-semibold">{formatPmPortfolioPercentage(department.completionCompliancePct)}</TableCell>
                          <TableCell>{riskBadge(department.openOverdue, department.missed)}{department.missed > 0 && department.openOverdue > 0 && <p className="mt-1 text-[9px] text-red-600">{department.missed} missed</p>}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs">{formatPmPortfolioDelay(department.oldestOpenOverdueMinutes)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>

              <div className="min-w-0 overflow-hidden rounded-lg border">
                <div className="border-b px-3 py-2.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold"><ShieldAlert className="h-3.5 w-3.5" />Machines Needing Attention · Top 15</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">Machines with the most outstanding or missed maintenance appear first.</p>
                </div>
                <div className="space-y-2 p-2 sm:hidden" data-testid="pm-machine-risk-mobile">
                  {topMachines.length === 0 ? <p className="p-3 text-xs text-muted-foreground">No machines had generated PM task cycles mature in this period.</p> : topMachines.map((machine) => (
                    <div key={machine.assetId} className="min-w-0 rounded-md border p-3">
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold">{machine.assetName}</p>
                          <p className="break-all text-xs text-muted-foreground">{machine.assetTag} · {machine.departmentName}</p>
                        </div>
                        {riskBadge(machine.openOverdue, machine.missed)}
                      </div>
                      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <div><dt className="text-muted-foreground">Matured</dt><dd className="font-semibold">{machine.maturedCycles}</dd></div>
                        <div><dt className="text-muted-foreground">Compliance</dt><dd className="font-semibold">{formatPmPortfolioPercentage(machine.completionCompliancePct)}</dd></div>
                        <div><dt className="text-muted-foreground">Oldest</dt><dd className="font-semibold">{formatPmPortfolioDelay(machine.oldestOpenOverdueMinutes)}</dd></div>
                      </dl>
                      {machine.missed > 0 && <p className="mt-1 text-xs text-red-600">{machine.missed} missed</p>}
                    </div>
                  ))}
                </div>
                <div className="hidden max-w-full overflow-x-auto overscroll-x-contain sm:block">
                  <Table className="min-w-[700px]">
                    <TableHeader><TableRow><TableHead className="text-xs">Machine</TableHead><TableHead className="text-xs">Department</TableHead><TableHead className="text-xs">Compliance</TableHead><TableHead className="text-xs">Exposure</TableHead><TableHead className="text-xs">Oldest</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {topMachines.length === 0 ? (
                        <TableRow><TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">No machines had generated PM task cycles mature in this period.</TableCell></TableRow>
                      ) : topMachines.map((machine) => (
                        <TableRow key={machine.assetId}>
                          <TableCell><p className="text-xs font-medium">{machine.assetName}</p><p className="font-mono text-[9px] text-muted-foreground">{machine.assetTag} · {machine.maturedCycles} due</p></TableCell>
                          <TableCell className="text-xs">{machine.departmentName}</TableCell>
                          <TableCell className="text-xs font-semibold">{formatPmPortfolioPercentage(machine.completionCompliancePct)}</TableCell>
                          <TableCell>{riskBadge(machine.openOverdue, machine.missed)}{machine.missed > 0 && machine.openOverdue > 0 && <p className="mt-1 text-[9px] text-red-600">{machine.missed} missed</p>}</TableCell>
                          <TableCell className="whitespace-nowrap text-xs">{formatPmPortfolioDelay(machine.oldestOpenOverdueMinutes)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>

            <div className="min-w-0 overflow-hidden rounded-lg border">
              <div className="border-b px-3 py-2.5">
                <p className="text-xs font-semibold">Longest Overdue Maintenance Tasks</p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">The ten maintenance tasks that have remained overdue the longest.</p>
              </div>
              <div className="space-y-2 p-2 sm:hidden" data-testid="pm-oldest-overdue-mobile">
                {data.oldestOpenOverdue.length === 0 ? <p className="p-3 text-xs text-muted-foreground">No open overdue PM cycles in this reporting window.</p> : data.oldestOpenOverdue.map((cycle) => (
                  <div key={cycle.identity} className="min-w-0 rounded-md border p-3">
                    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold">{cycle.assetName}</p>
                        <p className="break-all text-xs text-muted-foreground">{cycle.assetTag} · {cycle.departmentName}</p>
                      </div>
                      <Badge variant="destructive">Overdue</Badge>
                    </div>
                    <p className="mt-2 break-words text-xs">Task #{cycle.taskNumber} · {cycle.description}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      <div><dt className="text-muted-foreground">Due</dt><dd className="font-medium">{formatDateTime(cycle.dueAt)}</dd></div>
                      <div><dt className="text-muted-foreground">Delay</dt><dd className="font-semibold text-amber-600">{formatPmPortfolioDelay(cycle.delayMinutes)}</dd></div>
                      <div className="col-span-2"><dt className="text-muted-foreground">Work order</dt><dd className="break-all font-medium">{cycle.workOrderNumber || 'Not generated'} · {cycle.workOrderStatus.replace(/_/g, ' ')}</dd></div>
                    </dl>
                  </div>
                ))}
              </div>
              <div className="hidden max-w-full overflow-x-auto overscroll-x-contain sm:block">
                <Table className="min-w-[750px]">
                  <TableHeader><TableRow><TableHead className="text-xs">Machine</TableHead><TableHead className="text-xs">Task</TableHead><TableHead className="text-xs">Due</TableHead><TableHead className="text-xs">Work Order</TableHead><TableHead className="text-xs">Delay</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.oldestOpenOverdue.length === 0 ? (
                      <TableRow><TableCell colSpan={5} className="py-6 text-center text-xs text-muted-foreground">No open overdue PM cycles in this reporting window.</TableCell></TableRow>
                    ) : data.oldestOpenOverdue.map((cycle) => (
                      <TableRow key={cycle.identity}>
                        <TableCell><p className="text-xs font-medium">{cycle.assetName}</p><p className="font-mono text-[9px] text-muted-foreground">{cycle.assetTag} · {cycle.departmentName}</p></TableCell>
                        <TableCell><p className="font-mono text-[9px] text-muted-foreground">Task #{cycle.taskNumber} · {cycle.pmType.toUpperCase()}</p><p className="max-w-[320px] truncate text-xs" title={cycle.description}>{cycle.description}</p></TableCell>
                        <TableCell className="whitespace-nowrap text-[10px]">{formatDateTime(cycle.dueAt)}</TableCell>
                        <TableCell><p className="text-xs font-medium">{cycle.workOrderNumber}</p><p className="text-[9px] capitalize text-muted-foreground">{cycle.workOrderStatus.replace(/_/g, ' ')}</p></TableCell>
                        <TableCell className="whitespace-nowrap text-xs font-semibold text-amber-600">{formatPmPortfolioDelay(cycle.delayMinutes)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
