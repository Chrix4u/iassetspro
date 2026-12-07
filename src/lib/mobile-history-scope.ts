import type { Prisma } from '@prisma/client';
import type { MobileHistoryScope } from '@/services/mobile/mobileAI.service';
import { getPlantFilterWhere, type PlantScopeResult } from '@/lib/plant-scope';

export function buildMobileHistoryScope(scope: PlantScopeResult, userId: string, permissions: { assets: boolean; orders: boolean; ownOrders: boolean }, unavailable: string[], teamOrderIds: string[]): MobileHistoryScope {
  const plants = getPlantFilterWhere(scope);
  const assets: Prisma.AssetWhereInput = !permissions.assets || unavailable.includes('assets') || scope.denyAccess ? { id: { in: [] } } : plants;
  const orders: Prisma.WorkOrderWhereInput = !permissions.orders || unavailable.includes('work_orders') || scope.denyAccess ? { id: { in: [] } } : {
    ...plants,
    ...(permissions.ownOrders ? { OR: [{ assignedTo: userId }, { id: { in: teamOrderIds } }] } : {}),
    type: { notIn: [...(unavailable.includes('pm_schedules') ? ['preventive'] : []), ...(unavailable.includes('predictive') ? ['predictive'] : [])] },
    ...(unavailable.includes('pm_schedules') ? { pmScheduleId: null } : {}),
  };
  return { assets, orders };
}
