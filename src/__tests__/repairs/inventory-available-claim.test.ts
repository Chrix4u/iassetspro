import { describe,expect,it } from 'vitest';
import { inventoryAvailableClaim,inventoryMovementLocation } from '@/lib/inventory-available-claim';
describe('inventory available stock claim',()=>{
 const snapshot={id:'item',plantId:'plant-a',locationId:'store-a',unitOfMeasure:'each',currentStock:10,isActive:true,updatedAt:new Date('2026-01-01T00:00:00Z')};
 it('claims the exact plant, location, unit, quantity and revision',()=>{
  expect(inventoryAvailableClaim(snapshot,7)).toEqual({where:{...snapshot},data:{currentStock:7}});
  expect(inventoryMovementLocation(snapshot)).toEqual({allocationPlantId:'plant-a',allocationLocationId:'store-a',allocationUnit:'each'});
 });
 it('retains explicitly unassigned legacy buckets',()=>{
  expect(inventoryAvailableClaim({...snapshot,locationId:null},0).where).toMatchObject({locationId:null});
  expect(inventoryMovementLocation({...snapshot,locationId:null}).allocationLocationId).toBeNull();
 });
 it('rejects invalid or inactive stock before making any write',()=>{
  for(const stock of [-1,NaN,Infinity])expect(()=>inventoryAvailableClaim(snapshot,stock)).toThrow('VALIDATION');
  expect(()=>inventoryAvailableClaim({...snapshot,currentStock:-1},4)).toThrow('VALIDATION');
  expect(()=>inventoryAvailableClaim({...snapshot,isActive:false},4)).toThrow('VALIDATION');
 });
});
