import type { Prisma } from '@prisma/client';

// All existing stock writers use one snapshot contract. A future multi-location
// implementation must select a bucket before claiming this balance, never infer
// one from an item-wide total. Null location remains an explicit legacy bucket.
export type InventoryAvailableSnapshot = {
  id: string;
  plantId: string;
  locationId: string | null;
  unitOfMeasure: string;
  currentStock: number;
  isActive: boolean;
  updatedAt: Date;
};
export function inventoryAvailableClaim(snapshot:InventoryAvailableSnapshot,newStock:number): Prisma.InventoryItemUpdateManyArgs {
  if(!snapshot.isActive)throw new Error('VALIDATION:Cannot change available stock of an inactive inventory item');
  if(!Number.isFinite(snapshot.currentStock)||snapshot.currentStock<0||!Number.isFinite(newStock)||newStock<0)throw new Error('VALIDATION:Invalid available stock; reconcile the balance before continuing');
  return {
    where:{id:snapshot.id,plantId:snapshot.plantId,locationId:snapshot.locationId,unitOfMeasure:snapshot.unitOfMeasure,currentStock:snapshot.currentStock,isActive:true,updatedAt:snapshot.updatedAt},
    data:{currentStock:newStock},
  };
}
export function inventoryMovementLocation(snapshot:InventoryAvailableSnapshot){
  return {allocationPlantId:snapshot.plantId,allocationLocationId:snapshot.locationId,allocationUnit:snapshot.unitOfMeasure};
}
