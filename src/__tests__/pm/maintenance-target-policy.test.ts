import { describe,it,expect } from 'vitest';
import { isPmPartTarget,assertPmPartTarget,isPreventiveWorkOrder,isRepairWorkOrder,hasPartTarget,maintenanceWorkTarget } from '@/lib/maintenance-target-policy';
const part={id:'part1',assetId:'asset1',componentType:'part',lifecycleStatus:'operational'};
describe('maintenance targeting boundary',()=>{
 it('accepts only the registered part of the exact machine',()=>{expect(isPmPartTarget('asset1',part)).toBe(true);expect(isPmPartTarget('asset2',part)).toBe(false);expect(isPmPartTarget('asset1',null)).toBe(false);for(const componentType of ['assembly','subassembly','component','instrument'])expect(isPmPartTarget('asset1',{...part,componentType})).toBe(false);expect(()=>assertPmPartTarget('asset1',{...part,lifecycleStatus:'decommissioned'})).toThrow();});
 it('separates a repair target from diagnostic links',()=>{expect(isRepairWorkOrder('breakdown')).toBe(true);expect(isRepairWorkOrder('corrective')).toBe(true);expect(isRepairWorkOrder('emergency')).toBe(true);expect(isPreventiveWorkOrder('preventive')).toBe(true);expect(hasPartTarget({assetId:'asset1',componentIds:['part1']})).toBe(false);expect(hasPartTarget({assetId:'asset1',partId:'part1'})).toBe(true);});
});
