import type { OutageEventInput } from './period-analytics';

export interface EngineeringOutage extends OutageEventInput {
  id: string;
  title: string;
  status: string;
  workOrders: { id: string; woNumber: string; title: string; status: string }[];
}

export interface LoggedDowntime {
  id: string;
  downtimeStart: Date;
  downtimeEnd: Date | null;
  category: string;
  workOrder: EngineeringOutage['workOrders'][number] & { assetId: string | null; outageEventId: string | null };
}

/**
 * Existing engineering downtime logs are real work-order records, not
 * production estimates. Group overlapping unplanned legacy logs into one
 * physical outage episode; when a canonical event overlaps, its classification
 * owns the failure count. Explicitly linked logs defer to their canonical event.
 * Planned and partial-operation records are not full machine breakdowns.
 */
export function combineEngineeringOutages(
  canonical: EngineeringOutage[], logs: LoggedDowntime[], asOf: Date,
): EngineeringOutage[] {
  const byAsset = new Map<string, LoggedDowntime[]>();
  for (const log of logs) {
    const assetId = log.workOrder.assetId;
    if (!assetId || log.category !== 'unplanned' || log.workOrder.outageEventId) continue;
    if (log.downtimeStart >= asOf || (log.downtimeEnd ?? asOf) <= log.downtimeStart) continue;
    const list = byAsset.get(assetId) ?? [];
    list.push(log);
    byAsset.set(assetId, list);
  }
  const result = [...canonical];
  for (const [assetId, assetLogs] of byAsset) {
    const sorted = [...assetLogs].sort((a, b) => a.downtimeStart.getTime() - b.downtimeStart.getTime());
    let episode: LoggedDowntime[] = [];
    let end = 0;
    const flush = () => {
      if (!episode.length) return;
      const start = episode[0].downtimeStart;
      const open = episode.some(log => log.downtimeEnd == null);
      const overlaps = canonical.some(o => o.assetId === assetId && !o.isPlanned && !o.operationalRepair &&
        o.occurredAt.getTime() < end && (o.restoredAt ?? asOf).getTime() > start.getTime());
      const workOrders = [...new Map(episode.map(log => [log.workOrder.id, {
        id: log.workOrder.id, woNumber: log.workOrder.woNumber, title: log.workOrder.title, status: log.workOrder.status,
      }])).values()];
      result.push({
        id: 'wo-downtime:' + episode[0].id, assetId, title: 'Engineering work-order downtime',
        status: open ? 'open' : 'closed', occurredAt: start, restoredAt: open ? null : new Date(end),
        isPlanned: false, operationalRepair: false, failureClassified: overlaps ? 'non_qualifying' : 'qualifying',
        workOrders,
      });
    };
    for (const log of sorted) {
      if (episode.length && log.downtimeStart.getTime() >= end) { flush(); episode = []; end = 0; }
      episode.push(log);
      end = Math.max(end, Math.min((log.downtimeEnd ?? asOf).getTime(), asOf.getTime()));
    }
    flush();
  }
  return result;
}
