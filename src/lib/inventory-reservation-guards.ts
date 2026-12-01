import type { Prisma } from '@prisma/client';
import { reject } from '@/lib/inventory-relocation';

// Repair reservations already debit currentStock at approval. Generic reservations
// use the same available-stock accounting, with an explicit outstanding balance.
export async function openInventoryReservations(tx:Prisma.TransactionClient,itemId:string){
  const [general,repair]=await Promise.all([
    tx.inventoryRequestItem.aggregate({where:{itemId,quantityReserved:{gt:0}},_sum:{quantityReserved:true},_count:true}),
    tx.repairMaterialRequest.aggregate({where:{itemId,stockReserved:true,status:{in:['storekeeper_approved','store_approved','picking']}},_sum:{quantityApproved:true},_count:true}),
  ]);
  return {general:general._sum.quantityReserved??0,repair:repair._sum.quantityApproved??0,count:general._count+repair._count};
}
export async function assertNoOpenReservations(tx:Prisma.TransactionClient,itemId:string){
  const holds=await openInventoryReservations(tx,itemId);
  if(holds.count>0)return reject(409,'Resolve outstanding store reservations before changing stock counts, location, unit or active status');
}
