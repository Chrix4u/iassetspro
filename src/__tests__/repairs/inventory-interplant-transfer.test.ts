import {describe,it,expect} from 'vitest';
import {parseInterplantRequest,validateInterplantValuation,interplantScope} from '@/lib/inventory-interplant-transfer';
const a={plantId:'a',unitOfMeasure:'each',unitCost:25,category:'spare_part',supplierPartNumber:'OEM-1',isActive:true};
const b={...a,plantId:'b'};
describe('interplant inventory policy',()=>{
 it('preserves unit cost and transfer value',()=>expect(validateInterplantValuation(a,b,4)).toEqual({unit:'each',unitCost:25,transferValue:100}));
 it('rejects mismatched value, unit, plant, part number, inactive and missing cost',()=>{
   for(const d of [{...b,unitCost:26},{...b,unitCost:null},{...b,unitOfMeasure:'kg'},{...b,category:'tool'},{...b,plantId:'a'},{...b,supplierPartNumber:'OEM-2'},{...b,isActive:false}])expect(()=>validateInterplantValuation(a,d,4)).toThrow();
 });
 it('requires explicit physical equivalence evidence',()=>{
  const input={sourceItemId:'s',destinationItemId:'d',sourceLocationId:'x',destinationLocationId:'y',quantity:2,confirmEquivalent:true,equivalenceReason:'OEM part number verified'};
  expect(parseInterplantRequest(input).quantity).toBe(2);
  expect(()=>parseInterplantRequest({...input,confirmEquivalent:false})).toThrow();
  expect(()=>parseInterplantRequest({...input,quantity:-1})).toThrow();
 });
 it('limits lists to both authorized plants and requires unscoped context',()=>{
  const scope={plantId:null,accessiblePlantIds:['a','b'],isScoped:false,isSystemWide:false,accessLevel:null} as const;
  expect(interplantScope({...scope,accessiblePlantIds:['a','b']})).toEqual({sourcePlantId:{in:['a','b']},destinationPlantId:{in:['a','b']}});
  expect(interplantScope({...scope,accessiblePlantIds:['a','b'],isScoped:true,plantId:'a'})).toEqual({id:'__NO_CROSS_PLANT_SCOPE__'});
 });
});
