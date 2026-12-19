'use client';

/**
 * Weekly Machine Operating Records — CORRECTED compact industrial
 * spreadsheet (P0.2/P0.3/P1.7-9 of the corrections directive).
 *
 * P0.2 Reporting period: current ISO year/week auto-selected on mount
 * (server-provided currentIsoWeek); 52/53-week years handled via the
 * backend validatePeriod; previous/next navigation crosses year
 * boundaries; drafts are keyed by machine+year+week so navigating weeks
 * never saves a draft against the wrong week (stale-draft guard).
 *
 * P0.3 Autosave/bulk: per-record dirty tracking; drafts read through a ref
 * (latest values, never stale React closures); a queued bulk-save flusher
 * sends ONE controlled PUT request for all pending records (no hundreds
 * of parallel single-saves); save-status reflects ALL pending records.
 *
 * P1.7 Table: 28–30px default rows (compact 26px), 12–13px text, 3–4px/6–8px
 * padding, tabular numerals, sticky header, frozen code+name (compact code
 * only on narrow mobile), dynamic viewport-based table height, horizontal
 * scroll contained in the table, no large unused space below, MEASURED row
 * heights drive the virtualization window, expanded detail rows render OUT
 * of the virtualized flow so scroll positions never corrupt, server-side
 * pagination (offset/limit) with accurate filtered+total counts.
 *
 * P1.8 Default view = Production Data Entry (code/name/AT/ST/DT-P/DT-E/
 * variance/status/action); Reliability/Reconciliation/All expose the rest.
 * Abbreviated headings with explanatory title tooltips; full machine name
 * shown via the expandable detail row.
 *
 * P1.9 Toolbar: correct plant/department/production-line filter IDs (server
 * options always loaded — filters remain usable when results are empty),
 * unsaved edits preserved while filtering, mobile filter drawer,
 * Bulk-AT dialog + custom confirm dialogs (no window.prompt), keyboard
 * grid navigation, validated multi-cell paste.
 */

import { WEEKLY_METRIC_LABELS, weeklyMetricHeading } from '@/lib/weekly-reporting-labels';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/authStore';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger,
} from '@/components/ui/sheet';
import {
  Loader2, ChevronLeft, ChevronRight, Send, Copy, AlertCircle, CheckCircle2, Clock,
  Search, Download, Upload, Save, MoreHorizontal, Grip, FileText, Eraser, Info, SlidersHorizontal, Filter,
} from 'lucide-react';
import { validateWeeklyRecord, canSubmitWeeklyRow, isoWeeksInYear } from '@/lib/weekly-record-validation';

// ── Row model (mirrors /api/production-records/weekly GET) ────────────────

interface MetricOpt { na: boolean; reason?: string; value?: number }
export interface Row {
  assetId: string;
  code: string;
  name: string;
  plant: string;
  department: string | null;
  productionLineId: string | null;
  inputs: { at: number | null; st: number | null; dt: number | null };
  remarks: string | null;
  recordId: string | null;
  recordStatus: string;
  locked: boolean;
  engineering: {
    downtimeMinutes: number; failures: number; provisional: boolean;
    events: { id: string; title: string; occurredAt: string; restoredAt: string | null; status: string; workOrders: { id: string; woNumber: string; title: string; status: string }[] }[];
  };
  metrics: {
    ot: MetricOpt; mtbf: MetricOpt; mttr: MetricOpt; availabilityPct: MetricOpt;
    failureRatePer100OpMinutes: MetricOpt; utilizationPct: MetricOpt;
    varianceMinutes: number | null;
    statusFlags: { recordIncomplete: boolean; engineeringOpen: boolean };
  };
  reconciliation: { status: string; varianceMinutes: number | null };
}

type ColumnView = 'entry' | 'reconciliation' | 'reliability' | 'all';
type Density = 'compact' | 'regular';

// P1.8 — default Production Data Entry view with exactly the mandated columns
const VIEW_COLUMNS: Record<ColumnView, string[]> = {
  entry: ['row', 'code', 'name', 'at', 'st', 'dtP', 'dtE', 'variance', 'status', 'action'],
  reconciliation: ['row', 'code', 'name', 'dtP', 'dtE', 'variance', 'recon', 'status', 'action'],
  reliability: ['row', 'code', 'name', 'ot', 'nf', 'mtbf', 'mttr', 'avail', 'failRate', 'util', 'action'],
  all: ['row', 'code', 'name', 'at', 'st', 'dtP', 'dtE', 'variance', 'ot', 'nf', 'mtbf', 'mttr', 'avail', 'failRate', 'util', 'status', 'recon', 'action'],
};

// Full metric labels, units and explanatory tooltips
const COLUMN_META: Record<string, { label: string; title: string }> = {
  row: { label: '#', title: 'Row number' },
  code: { label: 'Code', title: 'Machine code (asset register)' },
  name: { label: 'Machine', title: 'Machine name — expand row for the full name' },
  at: { label: weeklyMetricHeading('at'), title: 'Available Time in minutes (production entry)' },
  st: { label: weeklyMetricHeading('st'), title: 'Total Stoppage Time in minutes — includes repair downtime' },
  dtP: { label: weeklyMetricHeading('dtP'), title: 'Production-recorded Repair Downtime in minutes' },
  dtE: { label: weeklyMetricHeading('dtE'), title: 'Engineering Repair Downtime (authoritative, union of outage events) — click for events' },
  variance: { label: weeklyMetricHeading('variance'), title: 'Downtime variance = DT-P − DT-E (minutes)' },
  ot: { label: weeklyMetricHeading('ot'), title: 'Operational Time = AT − ST' },
  nf: { label: weeklyMetricHeading('nf'), title: 'Number of distinct qualifying engineering failure events this week' },
  mtbf: { label: weeklyMetricHeading('mtbf'), title: 'Mean Time Between Failures = OT / NF (minutes)' },
  mttr: { label: weeklyMetricHeading('mttr'), title: 'Mean Time To Repair = engineering DT-E / NF (minutes)' },
  avail: { label: weeklyMetricHeading('avail'), title: 'Availability = MTBF / (MTBF + MTTR) × 100' },
  failRate: { label: weeklyMetricHeading('failRate'), title: 'Failure Rate = NF / OT × 100 — failures per 100 operating minutes (not a percentage)' },
  util: { label: weeklyMetricHeading('util'), title: 'Utilization = OT / AT × 100' },
  status: { label: 'Status', title: 'Record status (draft/submitted/approved/reconciled)' },
  recon: { label: 'Recon', title: 'Production ↔ engineering reconciliation status' },
  action: { label: '', title: 'Row actions' },
};

const fmt = (m: MetricOpt | null, digits = 2): string => {
  if (!m) return '—';
  if (m.na) return 'N/A';
  const v = m.value!;
  return Number.isInteger(v) ? String(v) : v.toFixed(digits);
};

const statusColors: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  matched: 'default', within_tolerance: 'secondary', discrepancy: 'destructive',
  production_missing: 'destructive', engineering_open: 'outline',
  under_investigation: 'destructive', reconciled: 'default', approved_exception: 'secondary',
  pending: 'outline',
};

interface DraftValues { at: number | null; st: number | null; dt: number | null; remarks: string | null }
type DraftKey = string; // `${assetId}:${year}:${week}` — P0.2 stale-draft guard

// ── Component ─────────────────────────────────────────────────────────────

export function WeeklyOperatingRecordsPage() {
  const hasPermission = useAuthStore(s => s.hasPermission);
  const canReview = hasPermission('production_records.approve');
  const canWrite = hasPermission('production_records.update');
  const [review, setReview] = useState<{ assetId: string; code: string; year: number; week: number; decision: 'approve' | 'return' } | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  // P0.2 — start at the CURRENT ISO year/week (validated server-side too).
  const [year, setYear] = useState<number>(() => {
    const now = new Date();
    return now.getUTCFullYear();
  });
  const [week, setWeek] = useState<number>(() => 1);
  const [currentIsoWeek, setCurrentIsoWeek] = useState<{ year: number; week: number } | null>(null);

  const [plantFilter, setPlantFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [lineFilter, setLineFilter] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [discrepancyOnly, setDiscrepancyOnly] = useState(false);
  const [columnView, setColumnView] = useState<ColumnView>('entry');
  const [density, setDensity] = useState<Density>('regular');

  const [rows, setRows] = useState<Row[]>([]);
  const [pageInfo, setPageInfo] = useState({ offset: 0, limit: 200, total: 0, filtered: 0 });
  const [completion, setCompletion] = useState({ expected: 0, submitted: 0, approved: 0, incomplete: 0, outstanding: 0 });
  const [weekMeta, setWeekMeta] = useState<{ weekStartDate: string; weekEndDate: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filter option sources (P1.9 — always populated even when rows are empty)
  const [plantOptions, setPlantOptions] = useState<{ id: string; code: string; name: string }[]>([]);
  const [deptOptions, setDeptOptions] = useState<{ id: string; name: string }[]>([]);
  const [lineOptions, setLineOptions] = useState<{ id: string; name: string }[]>([]);

  // P0.3 — drafts keyed by machine+year+week; ref-read latest values
  const [drafts, setDrafts] = useState<Record<DraftKey, DraftValues>>({});
  const draftsRef = useRef(drafts);
  useEffect(() => { draftsRef.current = drafts; }, [drafts]);
  const [cellErrors, setCellErrors] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<Record<DraftKey, 'dirty' | 'saving' | 'saved' | 'error'>>({});
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectedCount = selected.size;
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [eventsFor, setEventsFor] = useState<Row | null>(null);
  const [bulkAtOpen, setBulkAtOpen] = useState(false);
  const [bulkAtValue, setBulkAtValue] = useState('');
  const [importPreview, setImportPreview] = useState<null | {
    totalRows: number; validRows: number; errorRows: number; duplicateMachines: number;
    unknownMachines: number; approvedLocked: number; invalidValues: number;
    errors: { row: number; machine: string; kind: string; message: string }[];
  }>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const importFileReady = useRef<File | null>(null);

  // P0.3 — single queued bulk flush: one PUT for ALL pending records
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushingRef = useRef(false);
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);

  // P1.7 — virtualization with MEASURED row heights
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(560);
  const [rowH, setRowH] = useState(30); // measured at runtime
  const [bodyRef, setBodyRef] = useState<HTMLTableSectionElement | null>(null);

  const densityClass = density === 'compact'
    ? { row: 'h-[26px]', pad: 'py-[2px] px-[6px]', font: 'text-[12px]' }
    : { row: 'h-[28px]', pad: 'py-[2px] px-[7px]', font: 'text-[12.5px]' };

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setViewportH(Math.max(240, el.clientHeight - 30)); // minus sticky header
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  // Measure actual rendered row height (P1.7 — measured, not assumed)
  useEffect(() => {
    if (bodyRef) {
      const tr = bodyRef.querySelector('tr');
      if (tr) {
        const h = tr.getBoundingClientRect().height;
        if (h > 0 && Math.abs(h - rowH) > 1) setRowH(h);
      }
    }
  }, [bodyRef, rows, density]);

  // ── Data load (server-side pagination) ─────────────────────────────────

  const loadSequence = useRef(0);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const scopeKey = JSON.stringify([year, week, plantFilter, deptFilter, lineFilter, search, statusFilter, discrepancyOnly, pageInfo.offset, pageInfo.limit]);
  const scopeRef = useRef(scopeKey);
  useEffect(() => { scopeRef.current = scopeKey; }, [scopeKey]);
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({ year: String(year), week: String(week) });
      if (plantFilter) params.set('plantId', plantFilter);
      if (deptFilter) params.set('departmentId', deptFilter);
      if (lineFilter) params.set('productionLineId', lineFilter);
      if (search) params.set('search', search);
      if (statusFilter) params.set('status', statusFilter);
      if (discrepancyOnly) params.set('discrepancyOnly', 'true');
      params.set('limit', String(pageInfo.limit));
      params.set('offset', String(pageInfo.offset));
      const json = await api.get(`/api/production-records/weekly?${params.toString()}`);
      if (sequence !== loadSequence.current) return;
      if (json.success && json.data) {
        const data = json.data as {
          rows: Row[]; completion: typeof completion; page: typeof pageInfo;
          weekStartDate: string; weekEndDate: string;
          currentIsoWeek?: { year: number; week: number };
        };
        setRows(data.rows);
        setLoadedScope(scopeKey);
        setLineOptions((data as { areaOptions?: { id: string; name: string }[] }).areaOptions ?? []);
        setCompletion(data.completion);
        setPageInfo(data.page);
        setWeekMeta({ weekStartDate: data.weekStartDate, weekEndDate: data.weekEndDate });
        if (data.currentIsoWeek && currentIsoWeek == null) {
          setCurrentIsoWeek(data.currentIsoWeek);
          // P0.2 — auto-select the CURRENT ISO reporting week on first load
          setYear((y) => (y === data.currentIsoWeek!.year ? y : data.currentIsoWeek!.year));
          setWeek(data.currentIsoWeek!.week);
        }
        // Drafts stay keyed per machine+week — switching weeks does NOT
        // carry drafts over (stale-draft guard). Only cell errors reset.
        setCellErrors({});
      } else {
        setLoadError((json as { error?: string }).error ?? 'Failed to load weekly records');
        setRows([]);
      }
    } catch {
      if (sequence !== loadSequence.current) return;
      setLoadError('Failed to load weekly records — check your connection and permissions');
      setRows([]);
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [year, week, plantFilter, deptFilter, lineFilter, search, statusFilter, discrepancyOnly, pageInfo.offset, pageInfo.limit, scopeKey]);

  useEffect(() => { load(); }, [load]);

  // Filter options (P1.9 — independent of the current result set)
  useEffect(() => {
    (async () => {
      try {
        const [plants, depts] = await Promise.all([
          api.get('/api/plants?limit=100'),
          api.get('/api/departments?limit=200'),
        ]);
        setPlantOptions((plants.data as { id: string; code: string; name: string }[] | undefined) ?? []);
        setDeptOptions((depts.data as { id: string; name: string }[] | undefined) ?? []);
      } catch {
        // options fail → filters still usable as free text; not a data failure
      }
    })();
  }, []);

  // ── Draft management (P0.3) ─────────────────────────────────────────────

  const draftKey = useCallback((assetId: string) => `${assetId}:${year}:${week}`, [year, week]);

  const draftOf = useCallback(
    (r: Row): DraftValues => {
      const k = draftKey(r.assetId);
      const d = drafts[k];
      if (d) return d;
      // Initialize from the ACTUAL machine record (never an incomplete row object):
      return { at: r.inputs.at, st: r.inputs.st, dt: r.inputs.dt, remarks: r.remarks };
    },
    [draftKey, drafts],
  );

  const setDraftField = useCallback(
    (assetId: string, field: keyof DraftValues, value: number | string | null) => {
      if (submitting || !canWrite || !rows.some(r => r.assetId === assetId && !r.locked)) return;
      const k = draftKey(assetId);
      // The functional state update merges against the latest draft.
      const base: DraftValues = {
        at: rows.find((r) => r.assetId === assetId)?.inputs.at ?? null,
        st: rows.find((r) => r.assetId === assetId)?.inputs.st ?? null,
        dt: rows.find((r) => r.assetId === assetId)?.inputs.dt ?? null,
        remarks: rows.find((r) => r.assetId === assetId)?.remarks ?? null,
      };
      setDrafts((prev) => ({ ...prev, [k]: { ...(prev[k] ?? base), [field]: value } }));
      setSaveState((prev) => ({ ...prev, [k]: 'dirty' }));
      setCellErrors((e) => { const n = { ...e }; delete n[`${k}:${field}`]; return n; });
    },
    [draftKey, rows, canWrite, submitting],
  );

  // P0.3 — ONE queued bulk flush for all pending records
  const flushPending = useCallback(async () => {
    if (flushingRef.current || submittingRef.current) return;
    const pendingKeys = Object.entries(saveState)
      .filter(([, st]) => st === 'dirty')
      .map(([k]) => k)
      .filter((k) => k.endsWith(`:${year}:${week}`)); // only THIS week's drafts
    if (pendingKeys.length === 0) return;
    const sent = Object.fromEntries(pendingKeys.map(k => [k, draftsRef.current[k]]));
    flushingRef.current = true;
    setSaveState((prev) => {
      const n = { ...prev };
      pendingKeys.forEach((k) => { n[k] = 'saving'; });
      return n;
    });
    try {
      const records = pendingKeys.map((k) => {
        const [assetId] = k.split(':');
        const d = sent[k];
        return { assetId, at: d.at, st: d.st, dt: d.dt, remarks: d.remarks };
      });
      const json = await api.put(`/api/production-records/weekly`, { year, week, records });
      if (json.success && json.data) {
        const data = json.data as { saved: number; results: { assetId: string; ok: boolean; error?: string; failures?: { message: string }[] }[] };
        setSaveState((prev) => {
          const n = { ...prev };
          data.results.forEach((r) => {
            const k = `${r.assetId}:${year}:${week}`;
            if (r.ok) n[k] = draftsRef.current[k] === sent[k] ? 'saved' : 'dirty';
            else {
              n[k] = 'error';
              const msg = r.failures?.[0]?.message ?? r.error ?? 'save failed';
              toast.error(`${r.assetId}: ${msg}`);
            }
          });
          return n;
        });
        if (data.saved > 0) toast.success(`Autosaved ${data.saved} draft record(s)`);
      } else {
        pendingKeys.forEach((k) => setSaveState((prev) => ({ ...prev, [k]: 'error' })));
        toast.error('Autosave failed — drafts remain pending locally');
      }
    } catch {
      pendingKeys.forEach((k) => setSaveState((prev) => ({ ...prev, [k]: 'error' })));
      toast.error('Autosave failed — drafts remain pending locally');
    } finally {
      flushingRef.current = false;
    }
  }, [saveState, year, week]);
  useEffect(() => {
    if (submitting || !Object.keys(saveState).some(k => k.endsWith(`:${year}:${week}`) && saveState[k] === 'dirty')) return;
    const timer = setTimeout(() => { void flushPending(); }, 1500);
    flushTimer.current = timer;
    return () => clearTimeout(timer);
  }, [saveState, drafts, year, week, flushPending, submitting]);

  const pendingCount = useMemo(() => Object.values(saveState).filter((s) => s === 'dirty' || s === 'saving').length, [saveState]);
  const allSaved = pendingCount === 0 && Object.values(saveState).some((s) => s === 'saved');

  const saveDraftsNow = useCallback(() => {
    if (flushTimer.current) clearTimeout(flushTimer.current);
    void flushPending();
  }, [flushPending]);

  // ── Submit (never auto-submits incomplete records) ──────────────────────

  const submitReview = async () => {
    if (!review || reviewBusy) return;
    setReviewBusy(true);
    try {
      const response = await api.post('/api/production-records/weekly/review', { ...review, reason: reviewReason });
      if (!response.success) { toast.error((response as { error?: string }).error ?? 'Review failed'); return; }
      toast.success(review.code + (review.decision === 'approve' ? ' approved' : ' returned'));
      setReview(null);
      void load();
    } catch { toast.error('Review failed'); }
    finally { setReviewBusy(false); }
  };

  const readyRows = rows.filter(r => canSubmitWeeklyRow(r, draftOf(r)));
  const savingCurrentWeek = Object.entries(saveState).some(([k, state]) => k.endsWith(`:${year}:${week}`) && state === 'saving');
  const submissionBlocked = !canWrite || loading || !!loadError || loadedScope !== scopeKey || submitting || savingCurrentWeek;

  const submitRows = async (targets: Row[]) => {
    if (submissionBlocked || submittingRef.current || flushingRef.current || targets.length === 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    if (flushTimer.current) clearTimeout(flushTimer.current);
    let ok = 0;
    let failed = 0;
    const completedKeys: string[] = [];
    try {
      for (const r of targets) {
        const d = draftOf(r);
        if (!canSubmitWeeklyRow(r, d)) continue;
        try {
          const json = await api.post('/api/production-records/weekly', {
            assetId: r.assetId, year, week, action: 'submit',
            record: { at: d.at, st: d.st, dt: d.dt, remarks: d.remarks },
          });
          if (json.success) {
            ok += 1;
            completedKeys.push(draftKey(r.assetId));
          } else {
            failed += 1;
            const msg = (json as { error?: string; failures?: { message: string }[] }).failures?.[0]?.message
              ?? (json as { error?: string }).error ?? 'Submit failed';
            toast.error(`${r.code}: ${msg}`);
          }
        } catch {
          failed += 1;
          toast.error(`${r.code}: Submit failed — check your connection`);
        }
      }
      if (completedKeys.length) {
        setDrafts(prev => { const next = { ...prev }; completedKeys.forEach(k => delete next[k]); return next; });
        setSaveState(prev => { const next = { ...prev }; completedKeys.forEach(k => delete next[k]); return next; });
        toast.success(`${ok} record(s) submitted`);
      }
      if (failed) toast.error(`${failed} record(s) were not submitted; their drafts are retained`);
      if (scopeRef.current === scopeKey) await load();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const submitRow = (assetId: string) => submitRows(readyRows.filter(r => r.assetId === assetId));
  const submitAllReady = () => submitRows(readyRows);

  // ── Bulk AT (P1.9 custom dialog, not window.prompt) ─────────────────────

  const applyBulkAt = () => {
    const v = Number(bulkAtValue);
    if (!Number.isFinite(v) || v < 0 || v > 168 * 60) {
      toast.error('Available Time must be between 0 and 10080 minutes (168h)');
      return;
    }
    if (selected.size === 0) {
      toast.error('Select machines first (checkbox column)');
      return;
    }
    for (const assetId of selected) setDraftField(assetId, 'at', v);
    toast.success(`Total Available Time (AT) = ${v} min queued for ${selected.size} machine(s) — autosave will persist them`);
    setBulkAtOpen(false);
    setBulkAtValue('');
  };

  // ── Multi-cell paste (validated) ─────────────────────────────────────────

  const onPaste = (e: React.ClipboardEvent, anchorAssetId: string) => {
    if (submittingRef.current || !canWrite) { e.preventDefault(); return; }
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t') && !text.includes('\n')) return;
    e.preventDefault();
    const matrix = text.replace(/\r/g, '').split('\n').filter(Boolean).map((line) => line.split('\t'));
    const anchorIdx = rows.findIndex((r) => r.assetId === anchorAssetId);
    let applied = 0;
    const errs: string[] = [];
    matrix.forEach((cells, i) => {
      const target = rows[anchorIdx + i];
      if (!target || target.locked) return;
      const at = cells[0] !== '' ? Number(cells[0]) : null;
      const st = cells[1] !== '' ? Number(cells[1]) : null;
      const dt = cells[2] !== '' ? Number(cells[2]) : null;
      const failures = validateWeeklyRecord({ at, st, dt });
      if (failures.length > 0) { errs.push(`${target.code}: ${failures[0].message}`); return; }
      const k = draftKey(target.assetId);
      setDrafts((prev) => ({ ...prev, [k]: { at, st, dt, remarks: null } }));
      setSaveState((prev) => ({ ...prev, [k]: 'dirty' }));
      applied += 1;
    });
    if (errs.length) toast.error(`${errs[0]}${errs.length > 1 ? ` (+${errs.length - 1} more)` : ''}`);
    if (applied) toast.success(`Pasted ${applied} row(s)`);
  };

  // ── Keyboard grid navigation ────────────────────────────────────────────

  const onKeyNav = (e: React.KeyboardEvent<HTMLInputElement>, colIdx: number, rowIdx: number) => {
    const step = (dc: number, dr: number): string | null => {
      const nc = colIdx + dc;
      const nr = rowIdx + dr;
      if (nc < 0 || nc > 2 || nr < 0 || nr >= rows.length) return null;
      return `[data-grid-cell="${nr}:${nc}"]`;
    };
    let selector: string | null = null;
    // type=number inputs do not expose reliable caret positions
    // (selectionStart is null), so horizontal navigation activates when the
    // caret logic is unavailable and the value is fully selected or empty —
    // simple robust rule: navigate horizontally only with a modifier-free
    // arrow when the input holds no partial caret state we can inspect.
    const caretUnknown = e.currentTarget.selectionStart == null;
    if (e.key === 'Enter' || e.key === 'ArrowDown') selector = step(0, 1);
    else if (e.key === 'ArrowUp') selector = step(0, -1);
    else if (e.key === 'ArrowRight' && (caretUnknown || e.currentTarget.selectionStart === e.currentTarget.value.length)) selector = step(1, 0);
    else if (e.key === 'ArrowLeft' && (caretUnknown || e.currentTarget.selectionStart === 0)) selector = step(-1, 0);
    if (selector) {
      e.preventDefault();
      document.querySelector<HTMLInputElement>(selector)?.focus();
    }
  };

  // ── Week navigation across year boundaries (P0.2) ───────────────────────

  const prevWeek = () => {
    if (week <= 1) {
      const y = year - 1;
      setYear(y);
      setWeek(isoWeeksInYear(y)); // 52 or 53 — correct last week of prior year
    } else setWeek(week - 1);
  };
  const nextWeek = () => {
    if (week >= isoWeeksInYear(year)) { setYear(year + 1); setWeek(1); }
    else setWeek(week + 1);
  };

  // ── Excel import (preview → commit) ─────────────────────────────────────

  const runImport = async (preview: boolean) => {
    const file = importFileReady.current;
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    form.append('year', String(year));
    form.append('week', String(week));
    const json = await api.post(
      preview ? '/api/production-records/weekly/excel?preview=true' : '/api/production-records/weekly/excel',
      form,
    );
    if (!json.success) {
      toast.error((json as { error?: string }).error ?? 'Import failed');
      return;
    }
    const data = json.data as NonNullable<typeof importPreview> & { imported?: number; total?: number };
    if (preview) {
      setImportPreview(data);
    } else {
      toast.success(`Imported ${data.imported ?? 0} row(s) as drafts${data.errorRows ? `, ${data.errorRows} skipped` : ''}`);
      setImportPreview(null);
      importFileReady.current = null;
      load();
    }
  };

  // ── Virtualization window ────────────────────────────────────────────────

  const overscan = 6;
  const firstIdx = Math.max(0, Math.floor(scrollTop / rowH) - overscan);
  const lastIdx = Math.min(rows.length, Math.ceil((scrollTop + viewportH) / rowH) + overscan);
  const visibleRows = rows.slice(firstIdx, lastIdx);
  const rowNumberOffset = pageInfo.offset + firstIdx + 1;

  const columns = VIEW_COLUMNS[columnView];
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 640;

  const renderCell = (r: Row, col: string, rowIdx: number): React.ReactNode => {
    const d = draftOf(r);
    switch (col) {
      case 'row': return <span className="text-muted-foreground tabular-nums text-[11px]">{rowNumberOffset + rows.indexOf(r) - firstIdx}</span>;
      case 'code': return <span className="font-medium">{r.code}</span>;
      case 'name': return <span className="truncate block max-w-[170px]" title={r.name}>{r.name}</span>;
      case 'at': case 'st': case 'dtP': {
        const field = col === 'at' ? 'at' : col === 'st' ? 'st' : 'dt';
        const err = cellErrors[`${draftKey(r.assetId)}:${field}`];
        return (
          <div className="relative">
            <Input
              data-grid-cell={`${rowIdx}:${['at', 'st', 'dtP'].indexOf(col)}`}
              type="number" min={0} disabled={r.locked || !canWrite || submitting}
              value={d[field] ?? ''}
              onChange={(e) => setDraftField(r.assetId, field, e.target.value === '' ? null : Number(e.target.value))}
              onPaste={(e) => onPaste(e, r.assetId)}
              onKeyDown={(e) => onKeyNav(e, ['at', 'st', 'dtP'].indexOf(col), rowIdx)}
              placeholder="—"
              aria-label={`${COLUMN_META[col].title} ${r.code}`}
              className={`h-6 w-[68px] text-right tabular-nums px-1.5 text-xs ${err ? 'border-destructive' : ''}`}
            />
            {err && <span className="absolute left-0 -bottom-3 text-[9px] text-destructive whitespace-nowrap" role="alert">{err}</span>}
          </div>
        );
      }
      case 'dtE': return (
        <button
          type="button"
          className="underline decoration-dotted hover:text-primary tabular-nums text-right w-full"
          onClick={() => setEventsFor(r)}
          title={COLUMN_META[col].title}
        >
          {r.engineering.downtimeMinutes}{r.engineering.provisional ? '*' : ''}
        </button>
      );
      case 'variance': case 'var': return <span className="tabular-nums">{r.reconciliation.varianceMinutes ?? '—'}</span>;
      case 'ot': return <span className="tabular-nums">{fmt(r.metrics.ot, 0)}</span>;
      case 'nf': return <span className="tabular-nums">{r.engineering.failures}</span>;
      case 'mtbf': return <span className="tabular-nums">{fmt(r.metrics.mtbf, 0)}</span>;
      case 'mttr': return <span className="tabular-nums">{fmt(r.metrics.mttr, 0)}</span>;
      case 'avail': return <span className="tabular-nums">{fmt(r.metrics.availabilityPct)}</span>;
      case 'failRate': return <span className="tabular-nums">{fmt(r.metrics.failureRatePer100OpMinutes, 4)}</span>;
      case 'util': return <span className="tabular-nums">{fmt(r.metrics.utilizationPct)}</span>;
      case 'status': return (
        <Badge variant={r.locked ? 'default' : r.recordStatus === 'submitted' ? 'secondary' : 'outline'} className="text-[10px] h-4 px-1.5">
          {r.recordStatus}
        </Badge>
      );
      case 'recon': return (
        <Badge variant={statusColors[r.reconciliation.status] ?? 'outline'} className="text-[10px] h-4 px-1.5">
          {r.reconciliation.status.replace(/_/g, ' ')}
        </Badge>
      );
      case 'action': return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-6 w-6 p-0" aria-label={`Row actions for ${r.code}`}><MoreHorizontal className="h-3.5 w-3.5" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="text-xs">
            <DropdownMenuItem onSelect={() => setExpandedRow(expandedRow === r.assetId ? null : r.assetId)}>
              <FileText className="h-3 w-3 mr-1.5" /> Detail (full name, remarks, evidence)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setEventsFor(r)}>
              <Info className="h-3 w-3 mr-1.5" /> Engineering events & work orders
            </DropdownMenuItem>
            <DropdownMenuItem disabled={submissionBlocked || !canSubmitWeeklyRow(r, draftOf(r))} onSelect={() => submitRow(r.assetId)}>
              <Send className="h-3 w-3 mr-1.5" /> Submit record
            </DropdownMenuItem>
            {canReview && r.recordStatus === 'submitted' && <>
              <DropdownMenuItem onSelect={() => { setReviewReason(''); setReview({ assetId: r.assetId, code: r.code, year, week, decision: 'approve' }); }}>
                <CheckCircle2 className="h-3 w-3 mr-1.5" /> Approve submitted record
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { setReviewReason(''); setReview({ assetId: r.assetId, code: r.code, year, week, decision: 'return' }); }}>
                <AlertCircle className="h-3 w-3 mr-1.5" /> Return for correction
              </DropdownMenuItem>
            </>}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={r.locked || !canWrite || submitting}
              onSelect={() => {
                if (submittingRef.current || !canWrite || r.locked) return;
                const k = draftKey(r.assetId);
                setDrafts((prev) => ({ ...prev, [k]: { at: null, st: null, dt: null, remarks: null } }));
                setSaveState((prev) => ({ ...prev, [k]: 'dirty' }));
                        }}
            >
              <Eraser className="h-3 w-3 mr-1.5" /> Clear inputs
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
      default: return null;
    }
  };

  const filterControls = (
    <>
      <select className="border rounded h-7 px-1.5 bg-background text-xs" value={plantFilter} onChange={(e) => { setPageInfo((p) => ({ ...p, offset: 0 })); setPlantFilter(e.target.value); }} aria-label="Site filter">
        <option value="">All sites</option>
        {plantOptions.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
      </select>
      <select className="border rounded h-7 px-1.5 bg-background text-xs" value={deptFilter} onChange={(e) => { setPageInfo((p) => ({ ...p, offset: 0 })); setDeptFilter(e.target.value); }} aria-label="Department filter">
        <option value="">All departments</option>
        {deptOptions.map((dep) => <option key={dep.id} value={dep.id}>{dep.name}</option>)}
      </select>
      <select className="border rounded h-7 px-1.5 bg-background text-xs" value={lineFilter} onChange={(e) => { setPageInfo((p) => ({ ...p, offset: 0 })); setLineFilter(e.target.value); }} aria-label="Production area filter">
        <option value="">All production areas</option>
        {lineOptions.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
      <div className="relative">
        <Search className="h-3 w-3 absolute left-1.5 top-2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Machine…" className="h-7 w-[130px] pl-6 text-xs" aria-label="Machine search" />
      </div>
      <select className="border rounded h-7 px-1.5 bg-background text-xs" value={statusFilter} onChange={(e) => { setPageInfo(p => ({ ...p, offset: 0 })); setStatusFilter(e.target.value); }} aria-label="Record status filter">
        <option value="">Any status</option>
        {['missing', 'draft', 'returned', 'reopened', 'submitted', 'approved', 'reconciled'].map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <Button variant={discrepancyOnly ? 'default' : 'outline'} size="sm" className="h-7 px-2 text-xs" onClick={() => { setPageInfo(p => ({ ...p, offset: 0 })); setDiscrepancyOnly(!discrepancyOnly); }}>
        <AlertCircle className="h-3.5 w-3.5 mr-1" /> Discrepancies
      </Button>
    </>
  );

  return (
    <div className="flex flex-col min-w-0 gap-2 p-3 lg:h-screen">
      {/* ── Toolbar (P1.9) ── */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" className="h-7 px-2" onClick={prevWeek} aria-label="Previous week"><ChevronLeft className="h-3.5 w-3.5" /></Button>
          <Input type="number" value={year} min={2000} max={2100} onChange={(e) => setYear(Number(e.target.value))} className="w-[86px] shrink-0 h-7 px-2 tabular-nums text-xs" aria-label="Reporting year" />
          <span className="text-muted-foreground">W</span>
          <Input type="number" value={week} min={1} max={53} onChange={(e) => setWeek(Number(e.target.value))} className="w-[68px] shrink-0 h-7 px-2 tabular-nums text-xs" aria-label="Reporting week" />
          <Button variant="outline" size="sm" className="h-7 px-2" onClick={nextWeek} aria-label="Next week"><ChevronRight className="h-3.5 w-3.5" /></Button>
        </div>
        {weekMeta && <span className="text-muted-foreground tabular-nums text-xs">{weekMeta.weekStartDate} → {weekMeta.weekEndDate}</span>}

        <div className="hidden md:flex flex-wrap items-center gap-1.5">{filterControls}</div>
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs md:hidden" aria-label="Open filters"><Filter className="h-3.5 w-3.5" /> Filters</Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[280px] p-4">
            <SheetHeader className="p-0 pb-2"><SheetTitle className="text-sm">Weekly records filters</SheetTitle></SheetHeader>
            <div className="flex flex-col gap-2">{filterControls}</div>
          </SheetContent>
        </Sheet>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs"><SlidersHorizontal className="h-3.5 w-3.5 mr-1" /> View</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="text-xs">
            <DropdownMenuLabel>Column view</DropdownMenuLabel>
            {(['entry', 'reconciliation', 'reliability', 'all'] as ColumnView[]).map((v) => (
              <DropdownMenuItem key={v} onSelect={() => setColumnView(v)}>
                {v === 'entry' ? 'Production Data Entry' : v === 'reconciliation' ? 'Downtime Reconciliation' : v === 'reliability' ? 'Reliability Analysis' : 'All Columns'}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setDensity(density === 'compact' ? 'regular' : 'compact')} title="Toggle table density" aria-label="Toggle table density">
          <Grip className="h-3.5 w-3.5 mr-1" /> {density === 'compact' ? 'Compact' : 'Regular'}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 px-2 text-xs"><MoreHorizontal className="h-3.5 w-3.5" /> More</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="text-xs">
            <DropdownMenuLabel>Excel & bulk actions</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => window.open(`/api/production-records/weekly/excel?mode=template`, '_blank')}>
              <Download className="h-3 w-3 mr-1.5" /> Blank weekly template
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => window.open(`/api/production-records/weekly/excel?year=${year}&week=${week}&search=${encodeURIComponent(search)}&status=${statusFilter}&discrepancyOnly=${discrepancyOnly}`, '_blank')}>
              <Download className="h-3 w-3 mr-1.5" /> Export filtered records
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => window.open(`/api/production-records/weekly/excel?mode=reliability&year=${year}&week=${week}`, '_blank')}>
              <Download className="h-3 w-3 mr-1.5" /> Reliability export (all indicators)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => importFileRef.current?.click()}>
              <Upload className="h-3 w-3 mr-1.5" /> Import Excel (preview first)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setBulkAtOpen(true)}>
              <Copy className="h-3 w-3 mr-1.5" /> Bulk available time…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => window.open(`/api/production-records/weekly/report?year=${year}&week=${week}`, '_blank')}>
              <FileText className="h-3 w-3 mr-1.5" /> Print-friendly PDF report
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <input ref={importFileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) { importFileReady.current = f; void runImport(true); }
            e.target.value = '';
          }} />

        <div className="ml-auto flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground min-w-[110px] text-right" aria-live="polite">
            {pendingCount > 0 ? (
              <span className="text-amber-600">● {pendingCount} pending autosave</span>
            ) : allSaved ? (
              <span className="text-emerald-600 flex items-center gap-1"><CheckCircle2 className="h-3 w-3" /> all drafts saved</span>
            ) : (
              <span>no pending edits</span>
            )}
          </span>
          <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={!canWrite || submitting || savingCurrentWeek || loadedScope !== scopeKey || loading || !!loadError || !Object.entries(saveState).some(([k, state]) => k.endsWith(`:${year}:${week}`) && state === 'dirty')} onClick={saveDraftsNow}>
            <Save className="h-3.5 w-3.5 mr-1" /> Save Draft
          </Button>
          <Button size="sm" className="h-7 px-3 text-xs" disabled={submissionBlocked || readyRows.length === 0} title={readyRows.length === 0 ? 'Complete a valid machine record before submitting' : undefined} onClick={submitAllReady}>
            <Send className="h-3.5 w-3.5 mr-1" /> {submitting ? 'Submitting…' : 'Submit Weekly Records'}
          </Button>
        </div>
      </div>

      <Dialog open={review !== null} onOpenChange={open => { if (!open && !reviewBusy) setReview(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{review?.decision === 'approve' ? 'Approve weekly record' : 'Return weekly record'}</DialogTitle></DialogHeader>
          <p className="text-sm">{review?.code} — {review?.year}, week {review?.week}. {review?.decision === 'approve' ? 'Approval locks the submitted values. Engineering downtime must match production downtime and no outage may remain open.' : 'The record will be reopened for production to correct.'}</p>
          {review?.decision === 'return' && <textarea className="border rounded p-2 text-sm" aria-label="Return reason" maxLength={2000} value={reviewReason} onChange={e => setReviewReason(e.target.value)} />}
          <DialogFooter><Button variant="outline" disabled={reviewBusy} onClick={() => setReview(null)}>Cancel</Button><Button disabled={reviewBusy || (review?.decision === 'return' && !reviewReason.trim())} onClick={submitReview}>{reviewBusy ? 'Saving…' : review?.decision === 'approve' ? 'Approve' : 'Return record'}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Completion chips + honest error state */}
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <Badge variant="outline" className="h-5"><Clock className="h-3 w-3 mr-1" />Expected {completion.expected}</Badge>
        <Badge variant="secondary" className="h-5"><Send className="h-3 w-3 mr-1" />Submitted {completion.submitted}</Badge>
        <Badge className="h-5"><CheckCircle2 className="h-3 w-3 mr-1" />Approved {completion.approved}</Badge>
        <Badge variant="destructive" className="h-5"><AlertCircle className="h-3 w-3 mr-1" />Outstanding {completion.outstanding}</Badge>
        <span className="text-muted-foreground self-center">Failure Rate (FR): failures per 100 operating minutes · * provisional Engineering Downtime (DT-E)</span>
      </div>

      {loadError && (
        <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive flex items-center gap-2">
          <AlertCircle className="h-4 w-4" /> {loadError}
          <Button variant="outline" size="sm" className="h-6 ml-auto text-xs" onClick={load}>Retry</Button>
        </div>
      )}

      {/* ── The table (P1.7) ── */}
      <div className="rounded-md border overflow-hidden flex-1 min-h-[240px] flex flex-col">
        {loading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : (
          <div
            ref={tableScrollRef}
            className="overflow-auto flex-1 min-h-0"
            style={{ maxHeight: 'calc(100vh - 220px)' }}
            onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
          >
            <table className={`${densityClass.font}`} style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
              <thead className="sticky top-0 z-20">
                <tr>
                  <th className="sticky left-0 z-30 bg-background border-b border-r w-8" aria-label="Select row">
                    <Checkbox
                      checked={selectedCount > 0 && selectedCount === rows.length}
                      onCheckedChange={(c) => {
                        setSelected(c ? new Set(rows.map((r) => r.assetId)) : new Set());
                      }}
                      aria-label="Select all machines on page"
                    />
                  </th>
                  {columns.map((col) => (
                    <th
                      key={col}
                      title={COLUMN_META[col]?.title}
                      className={`bg-background border-b text-left font-medium align-bottom ${densityClass.pad} ${col === 'code' ? 'sticky left-8 z-20' : ''} ${col === 'name' && !isNarrow ? 'sticky left-[88px] z-20' : ''}`}
                    >
                      <span className={col in WEEKLY_METRIC_LABELS ? 'block w-[116px] whitespace-normal leading-[1.15] text-[11px]' : 'whitespace-nowrap'}>
                        {COLUMN_META[col]?.label}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody ref={setBodyRef}>
                {visibleRows.map((r, vi) => {
                  const rowIdx = firstIdx + vi;
                  return (
                    <tr key={r.assetId} className="hover:bg-muted/40 border-b" style={{ height: rowH }}>
                      <td className="sticky left-0 z-10 bg-background border-r align-middle">
                        <Checkbox
                          checked={selected.has(r.assetId)}
                          onCheckedChange={(c) => {
                            setSelected(prev => { const next = new Set(prev); if (c) next.add(r.assetId); else next.delete(r.assetId); return next; });
                          }}
                          aria-label={`Select ${r.code}`}
                        />
                      </td>
                      {columns.map((col) => (
                        <td
                          key={col}
                          className={`align-middle ${densityClass.pad} ${col === 'code' ? 'sticky left-8 z-10 bg-background border-r' : ''} ${col === 'name' && !isNarrow ? 'sticky left-[88px] z-10 bg-background border-r' : ''} ${['at', 'st', 'dtP', 'dtE', 'variance', 'var', 'ot', 'nf', 'mtbf', 'mttr', 'avail', 'failRate', 'util', 'row'].includes(col) ? 'text-right' : ''}`}
                        >
                          {renderCell(r, col, rowIdx)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {/* Expanded detail row OUTSIDE the virtualized tbody — scroll
                positions are unaffected by expansion (P1.7). */}
            {expandedRow && (() => {
              const r = rows.find((x) => x.assetId === expandedRow);
              if (!r) return null;
              const d = draftOf(r);
              return (
                <div className="border-t bg-muted/20 px-3 py-2 text-xs">
                  <div className="grid gap-2 md:grid-cols-2">
                    <div>
                      <p className="font-medium">{r.code} — <span className="font-normal">{r.name}</span></p>
                      <p className="text-muted-foreground mt-1">Dept {r.department ?? '—'} · area {r.productionLineId ?? '—'} · status {r.recordStatus}</p>
                      <textarea
                        className="w-full rounded border bg-background p-1.5 text-xs mt-1"
                        rows={2}
                        disabled={r.locked || !canWrite || submitting}
                        placeholder="Remarks — persisted with the record"
                        value={d.remarks ?? ''}
                        onChange={(e) => setDraftField(r.assetId, 'remarks', e.target.value)}
                        aria-label={`Remarks for ${r.code}`}
                      />
                    </div>
                    <div className="space-y-1">
                      <p className="font-medium">Computed (read-only)</p>
                      <p className="text-muted-foreground">Operational Time (OT) {fmt(r.metrics.ot, 0)} min · Number of Failures (NF) {r.engineering.failures} · Engineering Downtime (DT-E) {r.engineering.downtimeMinutes}{r.engineering.provisional ? ' (open outage — provisional)' : ''}</p>
                      <p className="text-muted-foreground">Downtime Variance (DV) {r.reconciliation.varianceMinutes ?? '—'} min · {r.reconciliation.status.replace(/_/g, ' ')}</p>
                      {r.engineering.events.length > 0 && (
                        <Button variant="link" size="sm" className="h-5 p-0 text-xs" onClick={() => setEventsFor(r)}>
                          {r.engineering.events.length} engineering event(s) — view
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
            {rows.length === 0 && !loadError && <p className="text-center text-muted-foreground py-6 text-xs">No machines match the current filters.</p>}
          </div>
        )}
      </div>

      {/* Server-side pagination footer (P1.7) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          Showing rows {rows.length ? pageInfo.offset + 1 : 0}–{Math.min(pageInfo.offset + rows.length, pageInfo.filtered)} of {pageInfo.filtered}
          {pageInfo.filtered !== pageInfo.total && ` (filtered: ${pageInfo.filtered})`} · virtualized window {firstIdx + 1}–{lastIdx} of {rows.length} · {columns.length} columns · {density} density
        </span>
        <span className="flex items-center gap-1">
          <Button variant="outline" size="sm" className="h-6 px-2 text-xs" disabled={pageInfo.offset === 0} onClick={() => setPageInfo((p) => ({ ...p, offset: Math.max(0, p.offset - p.limit) }))}>
            <ChevronLeft className="h-3 w-3" /> Prev page
          </Button>
          <span className="tabular-nums">{Math.floor(pageInfo.offset / pageInfo.limit) + 1}</span>
          <Button variant="outline" size="sm" className="h-6 px-2 text-xs" disabled={pageInfo.offset + rows.length >= pageInfo.filtered} onClick={() => setPageInfo((p) => ({ ...p, offset: p.offset + p.limit }))}>
            Next page <ChevronRight className="h-3 w-3" /></Button>
          <span className="ml-2">Bulk Total Available Time (AT): <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => setBulkAtOpen(true)}>Apply to {selectedCount} selected</Button></span>
        </span>
      </div>

      {/* Bulk AT dialog (P1.9 — custom dialog, no window.prompt) */}
      <Dialog open={bulkAtOpen} onOpenChange={setBulkAtOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle className="text-sm">Bulk Total Available Time (AT)</DialogTitle></DialogHeader>
          <p className="text-xs text-muted-foreground">
            Apply one Total Available Time (AT) value to the {selectedCount} selected machine(s) for {year}-W{week}.
            Values land as editable drafts — review, then Save Draft or Submit.
          </p>
          <Input
            type="number" min={0} max={10080}
            value={bulkAtValue}
            onChange={(e) => setBulkAtValue(e.target.value)}
            placeholder="Minutes (0–10080)"
            aria-label="Bulk available time in minutes"
            className="text-right tabular-nums"
          />
          <DialogFooter>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setBulkAtOpen(false)}>Cancel</Button>
            <Button size="sm" className="h-7 text-xs" onClick={applyBulkAt}>Apply</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Import preview dialog (P1.10) */}
      <Dialog open={importPreview != null} onOpenChange={(o) => { if (!o) setImportPreview(null); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle className="text-sm">Import preview — {year}-W{week}</DialogTitle></DialogHeader>
          {importPreview && (
            <div className="space-y-2 text-xs max-h-[420px] overflow-auto">
              <div className="grid grid-cols-2 gap-1.5">
                <Badge variant="secondary" className="h-5 justify-center">rows: {importPreview.totalRows}</Badge>
                <Badge className="h-5 justify-center">valid: {importPreview.validRows}</Badge>
                <Badge variant="destructive" className="h-5 justify-center">errors: {importPreview.errorRows}</Badge>
                <Badge variant="outline" className="h-5 justify-center">duplicates: {importPreview.duplicateMachines}</Badge>
                <Badge variant="outline" className="h-5 justify-center">unknown: {importPreview.unknownMachines}</Badge>
                <Badge variant="destructive" className="h-5 justify-center">approved locked: {importPreview.approvedLocked}</Badge>
                <Badge variant="destructive" className="h-5 justify-center">invalid values: {importPreview.invalidValues}</Badge>
              </div>
              {importPreview.errors.length > 0 && (
                <div className="rounded border p-2 space-y-1">
                  <p className="font-medium">Row-level errors (first {Math.min(20, importPreview.errors.length)}):</p>
                  {importPreview.errors.slice(0, 20).map((err, i) => (
                    <p key={i} className="text-muted-foreground">row {err.row} · {err.machine}: {err.message}</p>
                  ))}
                </div>
              )}
              <DialogFooter>
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setImportPreview(null)}>Cancel</Button>
                <Button size="sm" className="h-7 text-xs" disabled={importPreview.validRows === 0} onClick={() => void runImport(false)}>
                  Import {importPreview.validRows} valid row(s) as drafts
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Engineering events drawer (§7 drill-down) */}
      <Dialog open={eventsFor != null} onOpenChange={(o) => { if (!o) setEventsFor(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm">Engineering breakdown events — {eventsFor?.code} · {year}-W{week}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-[420px] overflow-auto text-xs">
            {eventsFor?.engineering.events.length === 0 && (
              <p className="text-muted-foreground">No engineering outage events recorded for this machine-week.</p>
            )}
            {eventsFor?.engineering.events.map((ev) => (
              <div key={ev.id} className="rounded border p-2">
                <p className="font-medium">{ev.title}</p>
                <p className="text-muted-foreground">
                  Occurred {new Date(ev.occurredAt).toLocaleString()} · restored {ev.restoredAt ? new Date(ev.restoredAt).toLocaleString() : '— (open, provisional)'} · {ev.status}
                </p>
                {ev.workOrders.length > 0 && (
                  <ul className="mt-1 list-disc list-inside text-muted-foreground">
                    {ev.workOrders.map((w) => <li key={w.id}>{w.woNumber} — {w.title} ({w.status})</li>)}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default WeeklyOperatingRecordsPage;
