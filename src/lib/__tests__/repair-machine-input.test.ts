import {describe,it,expect} from 'vitest';
import {parseRepairMachineInput} from '../repair-machine-input';
const base={name:'  Stenter 5 ',assetTag:' st-005 ',plantId:'plant-a',location:' Line 1 '};
describe('minimal repair machine identity',()=>{
 it('normalizes identity without requiring technical hierarchy',()=>{expect(parseRepairMachineInput(base)).toEqual({name:'Stenter 5',assetTag:'ST-005',plantId:'plant-a',location:'Line 1'});expect(parseRepairMachineInput({name:'Pump',assetTag:'P-1',plantId:'p'}).location).toBeNull();});
 it('rejects blank or malformed identity, hidden module fields and mass assignment',()=>{for(const v of [null,[],{...base,name:''},{...base,assetTag:'a b'},{...base,plantId:''},{...base,name:'a\nB'},{...base,name:'x'.repeat(161)},{...base,parentId:'p'},{...base,componentIds:['c']},{...base,meters:[]},{...base,createdById:'other'},{...base,purchaseCost:1},{...base,categoryId:'c'},{...base,isActive:false}])expect(()=>parseRepairMachineInput(v)).toThrow();});
});
