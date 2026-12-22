import { db } from '@/lib/db';
import { combineEngineeringOutages } from '@/lib/engineering-outage-source';

type HistoricalOutageScope = { plantId?: string | { in: string[] }; departmentId?: string };

/** Call only with the asset IDs already authorized by the request's plant filter. */
export async function loadEngineeringOutages(
  assetIds: string[], since: Date, until: Date, asOf = new Date(), scope: HistoricalOutageScope = {},
) {
  if (!assetIds.length) return [];
  const [canonical, logged] = await Promise.all([
    db.machineOutageEvent.findMany({
      where: { ...scope, assetId: { in: assetIds }, status: { notIn: ['cancelled', 'merged'] },
        occurredAt: { lt: until }, OR: [{ restoredAt: null }, { restoredAt: { gt: since } }] },
      select: { id: true, title: true, status: true, assetId: true, occurredAt: true, restoredAt: true,
        isPlanned: true, operationalRepair: true, failureClassified: true,
        workOrders: { select: { id: true, woNumber: true, title: true, status: true } } },
    }),
    db.workOrderDowntime.findMany({
      where: { workOrder: { ...scope, assetId: { in: assetIds }, outageEventId: null }, category: 'unplanned',
        downtimeStart: { lt: until }, OR: [{ downtimeEnd: null }, { downtimeEnd: { gt: since } }] },
      select: { id: true, category: true, downtimeStart: true, downtimeEnd: true,
        workOrder: { select: { id: true, woNumber: true, title: true, status: true, assetId: true, outageEventId: true } } },
    }),
  ]);
  return combineEngineeringOutages(canonical, logged, asOf);
}
