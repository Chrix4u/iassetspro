import type { Prisma } from '@prisma/client';
import { assertNoOpenReservations } from '@/lib/inventory-reservation-guards';
export class RelocationError extends Error {
  constructor(public readonly status:number,message:string){super(message);}
}
export function reject(status:number,message:string):never{throw new RelocationError(status,message);}
export function relocationError(error:unknown){
  if(error instanceof RelocationError)return {status:error.status,message:error.message};
  const code=(error as {code?:string}|null)?.code;
  if(code==='P2034'||code==='P2002'||code==='P2025')return {status:409,message:'Inventory or transfer changed concurrently. Refresh and review.'};
  return {status:500,message:'Could not process inventory transfer'};
}
export function parseRelocation(input:unknown){
  if(!input||typeof input!=='object')return reject(400,'Transfer details required');
  const {itemId,fromLocationId,toLocationId,quantity}=input as Record<string,unknown>;
  if(typeof itemId!=='string'||!itemId.trim()||typeof fromLocationId!=='string'||!fromLocationId.trim()||typeof toLocationId!=='string'||!toLocationId.trim()||fromLocationId===toLocationId)return reject(400,'Choose an item and two different registered locations');
  if(typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<=0)return reject(400,'Quantity must be a positive finite number');
  return {itemId,fromLocationId,toLocationId,quantity};
}
export async function validateRelocation(tx:Prisma.TransactionClient,item:{id:string;plantId:string;locationId:string|null;currentStock:number;isActive:boolean},input:ReturnType<typeof parseRelocation>){
  await assertNoOpenReservations(tx,item.id);
  if(!item.isActive)return reject(400,'Inactive inventory cannot be relocated');
  if(!item.locationId||item.locationId!==input.fromLocationId)return reject(409,'Source must match registered item location');
  if(!Number.isFinite(item.currentStock)||item.currentStock<=0||item.currentStock!==input.quantity)return reject(409,'Only whole-stock relocation is supported. Refresh the current quantity. Partial transfers require a location balance ledger.');
  const locations=await tx.inventoryLocation.findMany({where:{id:{in:[input.fromLocationId,input.toLocationId]},isActive:true},select:{id:true,name:true,plantId:true,items:{select:{plantId:true}}}});
  if(locations.length!==2)return reject(409,'Both locations must be active');
  // Ownership is explicit; a verified empty destination is now valid. Legacy
  // or conflicting locations must be reconciled before stock is relocated.
  if(locations.some(l=>l.plantId!==item.plantId||l.items.some(i=>i.plantId!==item.plantId)))return reject(409,'Both locations must have confirmed ownership by this plant and consistent inventory assignments');
  return locations.find(l=>l.id===input.toLocationId)!;
}
