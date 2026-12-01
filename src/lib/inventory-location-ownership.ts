import type { Prisma } from '@prisma/client';
import { hasAnyPermission, isAdmin, type SessionData } from '@/lib/auth';
import type { PlantScopeResult } from '@/lib/plant-scope';
import { reject } from '@/lib/inventory-relocation';

export function canReadInventoryLocations(session:SessionData){
  return isAdmin(session)||hasAnyPermission(session,['inventory_locations.view','inventory_locations.create','inventory_locations.update','inventory_locations.delete','inventory_transfers.view','inventory_transfers.create','inventory_transfers.update','inventory_transfers.approve','inventory.view_all','inventory.manage','inventory.create','inventory.update','inventory_adjustments.create','inventory_adjustments.view']);
}
export function inventoryLocationWhere(scope:PlantScopeResult):Prisma.InventoryLocationWhereInput {
  if(scope.denyAccess)return {id:'__ACCESS_DENIED__'};
  if(scope.isSystemWide)return {};
  const ids=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
  // Existing unowned locations are visible only when all registered items
  // establish one authorized plant context. Visibility is not ownership.
  return {OR:[{plantId:{in:ids}},...ids.map(plantId=>({plantId:null,items:{some:{plantId},every:{plantId}}}))]};
}
export async function validateLocationOwner(tx:Prisma.TransactionClient,plantId:string,id?:string){
  if(!await tx.plant.findFirst({where:{id:plantId,isActive:true},select:{id:true}}))return reject(400,'Choose an active plant');
  if(!id)return;
  if(await tx.inventoryItem.findFirst({where:{locationId:id,plantId:{not:plantId}},select:{id:true}}))return reject(409,'Existing inventory assignments need reconciliation before confirming this plant');
  if(await tx.inventoryTransfer.findFirst({where:{OR:[{fromLocationId:id},{toLocationId:id}],item:{is:{plantId:{not:plantId}}}},select:{id:true}}))return reject(409,'Existing transfer history needs reconciliation before confirming this plant');
}
export async function registeredInventoryLocation(tx:Prisma.TransactionClient,locationId:string,plantId:string){
  const location=await tx.inventoryLocation.findFirst({where:{id:locationId,plantId,isActive:true},select:{id:true,name:true}});
  if(!location)return reject(409,'Choose an active registered location owned by this plant');
  if(await tx.inventoryItem.findFirst({where:{locationId,plantId:{not:plantId}},select:{id:true}}))return reject(409,'Location assignments require reconciliation');
  return location;
}
export const locationTypes=['warehouse','storeroom','tool_crib','site','staging','production','picking','receiving'] as const;
export function parseLocationFields(body:Record<string,unknown>,creating=false):Prisma.InventoryLocationUpdateManyMutationInput {
  const data:Prisma.InventoryLocationUpdateManyMutationInput={};
  for(const field of ['name','code'] as const){
    if(creating||body[field]!==undefined){
      const v=body[field];
      if(typeof v!=='string'||!v.trim()||v.trim().length>200)return reject(400,'Name and code are required and must be at most 200 characters');
      data[field]=v.trim();
    }
  }
  if(creating||body.type!==undefined){
    const v=body.type??'warehouse';
    if(typeof v!=='string'||!(locationTypes as readonly string[]).includes(v))return reject(400,'Invalid location type');
    data.type=v;
  }
  if(body.address!==undefined){
    if(body.address!==null&&(typeof body.address!=='string'||body.address.length>2000))return reject(400,'Invalid address');
    data.address=typeof body.address==='string'?body.address.trim()||null:null;
  }
  if(body.isActive!==undefined){
    if(typeof body.isActive!=='boolean')return reject(400,'Invalid active status');
    data.isActive=body.isActive;
  }
  return data;
}
