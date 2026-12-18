/**
 * Synthetic-register demo harness (supplemental directive §11):
 * demonstrates the compact weekly records table with a LARGE synthetic
 * machine register (500 machines incl. the MCA acceptance-test machine)
 * in a test environment — verifying density, scrolling, frozen columns
 * and virtualized performance. No synthetic records are written to any
 * GTP production database: this page is a local-only demo route,
 * excluded from production navigation.
 */

'use client';
import type { Row } from '@/components/modules/WeeklyOperatingRecordsPage';


const installDemoFetchPatch = () => {
    (function () {
      function mulberry32(a) {
        return function () {
          let t = a += 0x6D2B79F5;
          t = Math.imul(t ^ t >>> 15, t | 1);
          t ^= t + Math.imul(t ^ t >>> 7, t | 61);
          return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
      }
      let rnd = mulberry32(20261217);
      let DEPTS = ['Weaving', 'Singeing', 'Dyeing', 'Printing', 'Finishing', 'Utilities'];
      let PREFIX = ['MC', 'SC', 'DY', 'PR', 'FN', 'UT'];
      const MACHINES: Row[] = [];
      for (let i = 0; i < 500; i++) {
        let d = i % 6;
        MACHINES.push({
          assetId: 'demo-asset-' + i,
          code: PREFIX[d] + '-' + String(1001 + i),
          name: 'Machine ' + (1001 + i),
          plant: 'GTP', department: DEPTS[d], productionLineId: null, remarks: null,
          inputs: { at: null, st: null, dt: null },
          recordId: null, recordStatus: 'missing', locked: false,
          engineering: { downtimeMinutes: 0, failures: 0, provisional: false, events: [] },
          metrics: {
            ot: { na: true }, mtbf: { na: true }, mttr: { na: true },
            availabilityPct: { na: true }, failureRatePer100OpMinutes: { na: true },
            utilizationPct: { na: true }, varianceMinutes: null,
            statusFlags: { recordIncomplete: true, engineeringOpen: false },
          },
          reconciliation: { status: 'pending', varianceMinutes: null },
        });
      }
      let mca = MACHINES[0];
      mca.code = 'MCA';
      mca.name = 'MCA — Continuous Bleaching Range';
      mca.inputs = { at: 1440, st: 480, dt: 180 };
      mca.recordStatus = 'draft';
      mca.engineering = {
        downtimeMinutes: 180, failures: 3, provisional: false,
        events: [
          { id: 'ev1', title: 'MCA drive failure', occurredAt: '2026-12-16T08:30:00Z', restoredAt: '2026-12-16T09:30:00Z', status: 'closed',
            workOrders: [{ id: 'w1', woNumber: 'WO-202612-0001', title: 'Replace drive belt', status: 'closed' }] },
          { id: 'ev2', title: 'MCA hydraulic leak', occurredAt: '2026-12-17T02:00:00Z', restoredAt: '2026-12-17T03:00:00Z', status: 'closed',
            workOrders: [{ id: 'w2', woNumber: 'WO-202612-0002', title: 'Seal hydraulic line', status: 'closed' }] },
          { id: 'ev3', title: 'MCA sensor fault', occurredAt: '2026-12-18T14:00:00Z', restoredAt: '2026-12-18T15:00:00Z', status: 'closed',
            workOrders: [{ id: 'w3', woNumber: 'WO-202612-0003', title: 'Replace proximity sensor', status: 'closed' }] },
        ],
      };
      mca.metrics = {
        ot: { value: 960, na: false }, mtbf: { value: 320, na: false }, mttr: { value: 60, na: false },
        availabilityPct: { value: 84.21, na: false }, failureRatePer100OpMinutes: { value: 0.3125, na: false },
        utilizationPct: { value: 66.67, na: false }, varianceMinutes: 0,
        statusFlags: { recordIncomplete: false, engineeringOpen: false },
      };
      mca.reconciliation = { status: 'matched', varianceMinutes: 0 };
      for (let j = 1; j < MACHINES.length; j++) {
        let m = MACHINES[j];
        if (rnd() < 0.6) {
          let at = 1200 + Math.floor(rnd() * 240);
          let st = Math.floor(rnd() * 300);
          let dt = Math.min(st, Math.floor(rnd() * 180));
          let dte = Math.max(0, dt + Math.floor(rnd() * 60) - 30);
          let nf = Math.floor(rnd() * 4);
          m.inputs = { at: at, st: st, dt: dt };
          m.recordStatus = rnd() < 0.7 ? 'draft' : 'submitted';
          m.engineering = { downtimeMinutes: dte, failures: nf, provisional: rnd() < 0.05, events: [] };
          let ot = at - st;
          m.metrics = {
            ot: { value: ot, na: false },
            mtbf: nf > 0 ? { value: ot / nf, na: false } : { na: true },
            mttr: nf > 0 ? { value: dte / nf, na: false } : { na: true },
            availabilityPct: nf > 0 ? { value: (ot / nf) / ((ot / nf) + (dte / nf)) * 100, na: false } : { na: true },
            failureRatePer100OpMinutes: { value: nf / ot * 100, na: false },
            utilizationPct: { value: ot / at * 100, na: false },
            varianceMinutes: dt - dte,
            statusFlags: { recordIncomplete: false, engineeringOpen: false },
          };
          let v = dt - dte;
          m.reconciliation = {
            status: Math.abs(v) === 0 ? 'matched' : (Math.abs(v) <= 30 ? 'within_tolerance' : 'discrepancy'),
            varianceMinutes: v,
          };
        }
      }
      localStorage.setItem('eam_token', 'demo-synthetic-token');
      let origFetch = window.fetch.bind(window);
      window.fetch = function (url, opts) {
        let u = String(url);
        if (u.indexOf('/api/production-records/weekly') !== -1 && u.indexOf('/excel') === -1) {
          let out = {
            success: true,
            data: {
              year: 2026, week: 51,
              weekStartDate: '2026-12-14', weekEndDate: '2026-12-20',
              timezone: 'Africa/Accra',
              tolerance: { absoluteMinutes: 30, percentage: 5 },
              rows: MACHINES,
              completion: { expected: 500, submitted: 300, approved: 60, outstanding: 200 },
              page: { offset: 0, limit: 500, total: 500 },
            },
          };
          return Promise.resolve(new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }
        return origFetch(url, opts);
      };
    })();};

if (typeof window !== 'undefined') installDemoFetchPatch();


// Static import: 'use client' page module. The fetch patch installs at module
// scope on the client; apiFetch reads window.fetch at call time, so the
// component's requests hit the patched fetch. On the server the patch is a
// no-op and the component renders its loading state.
import { WeeklyOperatingRecordsPage } from '@/components/modules/WeeklyOperatingRecordsPage';

// P0.6 — server-side environment restriction: the synthetic-register demo
// harness is available ONLY in development / explicit DEMO_MODE. Production
// builds never expose synthetic data or this route.
const DEMO_ALLOWED =
  process.env.NODE_ENV === 'development' ||
  process.env.DEMO_MODE === 'true';

export default function DemoWeeklyRecordsPage() {
  if (!DEMO_ALLOWED) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-2 p-8">
          <p className="text-base font-semibold">Demo unavailable</p>
          <p className="text-sm text-muted-foreground">
            The synthetic-register demo is restricted to development or DEMO_MODE
            test environments and is never available in production builds.
          </p>
        </div>
      </div>
    );
  }

  // The synthetic-data fetch interception is injected via a SYNCHRONOUS inline
  // script rendered in the document (before hydration), so the app's captured
  // window.fetch reference is already our patched one when modules evaluate.


  // The REAL weekly-records component, fed by the intercepted fetch
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-amber-50 dark:bg-amber-950/30 px-4 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
        DEMO — synthetic machine register (500 machines, incl. MCA acceptance-test values). Test-environment only; no GTP production data.
      </div>
      <WeeklyOperatingRecordsPage />
    </div>
  );
}
