import {describe,it,expect} from 'vitest';
import {componentHealthEstimate} from './component-health-estimate';
describe('component health display evidence',()=>{
 it('suppresses default numeric values for uncommissioned components',()=>expect(componentHealthEstimate({lifecycleStatus:'uncommissioned',healthScore:100})).toBeNull());
 it('preserves legitimate numeric estimates including zero and rejects missing/out-of-range values',()=>{expect(componentHealthEstimate({lifecycleStatus:'operational',healthScore:0})).toBe(0);expect(componentHealthEstimate({healthScore:80})).toBe(80);for(const score of [null,undefined,NaN,-1,101,'100'])expect(componentHealthEstimate({healthScore:score})).toBeNull();});
});
