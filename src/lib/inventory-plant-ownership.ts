import { db } from '@/lib/db';
import type { SessionData } from '@/lib/auth';
import { canAccessPlantStrict, type PlantScopeResult } from '@/lib/plant-scope';

/** A plant read grant is not an inventory mutation grant. */
export async function canWriteInventoryPlant(scope: PlantScopeResult, session: SessionData, plantId: string): Promise<boolean> {
  if (!plantId || !canAccessPlantStrict(scope, plantId)) return false;
  if (scope.isSystemWide || scope.accessLevel === 'admin') return true;
  if (scope.isScoped) return scope.accessLevel === 'write';
  const member = await db.userPlant.findFirst({
    where: { userId: session.userId, plantId },
    select: { accessLevel: true },
  });
  return member?.accessLevel === 'write' || member?.accessLevel === 'admin';
}
