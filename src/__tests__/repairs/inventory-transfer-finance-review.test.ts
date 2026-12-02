import { describe,it,expect } from 'vitest';
import { previewTransferCost,transferEvidenceLeg } from '@/lib/inventory-transfer-finance-review';
const source={id:'a',plantId:'a',itemCode:'A',unitOfMeasure:'each',unitCost:25,currentStock:10,category:'spare_part',supplierPartNumber:'OEM',isActive:true};
const dest={...source,id:'b',plantId:'b',itemCode:'B',unitCost:30,currentStock:2};
describe('finance review evidence (not journal posting)',()=>{
 it('exposes variance without selecting a valuation or currency policy',()=>expect(previewTransferCost(source,dest,4)).toMatchObject({sourceValue:100,destinationAtExistingCost:120,variance:20,policyRequired:true,postingPermitted:false,currency:null}));
 it('rejects missing, invalid costs and insufficient recorded quantity',()=>{expect(()=>previewTransferCost(source,{...dest,unitCost:null},4)).toThrow();expect(()=>previewTransferCost(source,dest,11)).toThrow();expect(()=>previewTransferCost(source,{...dest,unitCost:-1},4)).toThrow();});
 it('conserves recorded value across dispatch, partial receipt, return and loss',()=>{
  const rows=[transferEvidenceLeg('dispatch',4,25),transferEvidenceLeg('receipt',2,25),transferEvidenceLeg('return',1,25),transferEvidenceLeg('writeoff',1,25),transferEvidenceLeg('report',1,25)];
  expect(rows.map(r=>r.transitDelta).reduce((a,b)=>a+b,0)).toBe(0);
  for(const r of rows)expect(Object.values(r).reduce((a,b)=>a+b,0)).toBe(0);
 });
});
