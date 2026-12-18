import { describe, it, expect } from 'vitest';
import { combineEngineeringOutages, type LoggedDowntime, type EngineeringOutage } from '../engineering-outage-source';
import { buildPeriodAnalytics, computeMachineDowntimeInPeriod, weekStartsInPeriod } from '../period-analytics';

const d = (s: string) => new Date(s);
const since = d('2026-12-07T00:00Z');
const until = d('2026-12-21T00:00Z');
const asOf = until;
const machine = { assetId: 'a', assetTag: 'MCA', plantId: 'p', departmentId: null, productionLineId: null };
const log = (id: string, start: string, end: string | null, category = 'unplanned'): LoggedDowntime => ({
  id, category, downtimeStart: d(start), downtimeEnd: end ? d(end) : null,
  workOrder: { id, assetId: 'a', woNumber: id, status: 'completed', title: 'Synthetic repair', outageEventId: null },
});
const record = (week: number) => ({...machine, year: 2026, week, at: 1440, st: 480, dtP: 180,
  status: 'approved', engineeringDowntimeMinutes: 999, engineeringFailures: 999, provisional: false });
describe('existing engineering downtime integration', () => {
  it('unions overlapping engineering WO logs, excludes planned and partial, links drilldown WOs', () => {
    const events = combineEngineeringOutages([], [
      log('r1','2026-12-08T07:00Z','2026-12-08T09:00Z'),
      log('r2','2026-12-08T08:00Z','2026-12-08T10:00Z'),
      log('r3','2026-12-08T11:00Z','2026-12-08T12:00Z','planned'),
      log('r4','2026-12-08T12:00Z','2026-12-08T13:00Z','partial'),
    ], asOf);
    expect(events).toHaveLength(1);
    expect(events[0].workOrders).toHaveLength(2);
    expect(computeMachineDowntimeInPeriod(events,{since,until},asOf).get('a')).toMatchObject({downtimeMinutes:180,failureCount:1});
  });
  it('canonical failure count wins when logs overlap it', () => {
    const canonical: EngineeringOutage = { id:'e1', assetId:'a', title:'Failure', status:'closed',
      occurredAt:d('2026-12-08T07:00Z'), restoredAt:d('2026-12-08T09:00Z'),
      isPlanned:false, operationalRepair:false, failureClassified:'qualifying', workOrders:[] };
    const events = combineEngineeringOutages([canonical],[log('r1','2026-12-08T08:00Z','2026-12-08T10:00Z')],asOf);
    expect(computeMachineDowntimeInPeriod(events,{since,until},asOf).get('a')).toMatchObject({downtimeMinutes:180,failureCount:1});
  });
  it('allocates live downtime per machine-week, not entire period once per record', () => {
    const logs = [log('r1','2026-12-08T07:00Z','2026-12-08T10:00Z'),log('r2','2026-12-15T07:00Z','2026-12-15T10:00Z')];
    const outages = combineEngineeringOutages([],logs,asOf);
    const result = buildPeriodAnalytics({ period:{since,until}, expectedMachines:[machine], outages,
      outagesAuthoritative:true, records:[record(50),record(51)], groupBy:'machine',asOf });
    expect(result.fleet).toMatchObject({ atTotal:2880, otTotal:1920, dtETotal:360, nfTotal:2 });
    const missing = buildPeriodAnalytics({ period:{since,until}, expectedMachines:[machine], outages,
      outagesAuthoritative:true, records:[record(51)], groupBy:'machine',asOf });
    expect(missing.fleet.dtETotal).toBe(360);
    expect(missing.completion.incomplete).toBe(1);
  });
  it('live empty source overrides stale snapshot, and exact Mondays determine reporting coverage', () => {
    const result = buildPeriodAnalytics({period:{since,until},expectedMachines:[machine],outages:[],
      outagesAuthoritative:true,records:[record(50),record(51)],groupBy:'machine',asOf});
    expect(result.fleet.dtETotal).toBe(0);
    expect(result.fleet.nfTotal).toBe(0);
    expect(weekStartsInPeriod({since:d('2026-12-01T00:00Z'),until:d('2027-01-01T00:00Z')}).map(x=>x.getUTCDate())).toEqual([7,14,21,28]);
  });
});
