import {describe,it,expect} from 'vitest';
import {compareMinimalRepairs,MINIMAL_REPAIRS_MODULES} from '../vendor-repairs-readiness';
const row=(code:string)=>({code,core:code==='core'||code==='modules',allowed:true,vendorAuthorized:true,licensed:true,operational:true,requiresReview:false,validFrom:null,validUntil:null});
const all=()=>MINIMAL_REPAIRS_MODULES.map(row);
describe('minimal Repairs baseline comparison',()=>{
 it('matches only the complete required operational set; inactive optional modules do not interfere',()=>{expect(compareMinimalRepairs([...all(),{...row('pm_schedules'),licensed:false,vendorAuthorized:false,operational:false}])).toMatchObject({state:'matches_minimal_baseline',extras:[],reviewCodes:[]});});
 it('distinguishes licensed inactive from unlicensed and missing requirements',()=>{const result=compareMinimalRepairs(all().filter(m=>m.code!=='modules').map(m=>m.code==='repairs'?{...m,operational:false}:m.code==='work_orders'?{...m,operational:false,licensed:false}:m));expect(result.state).toBe('incomplete');expect(result.required).toContainEqual({code:'repairs',state:'activation_required'});expect(result.required).toContainEqual({code:'work_orders',state:'not_licensed'});expect(result.required).toContainEqual({code:'modules',state:'unavailable'});});
 it('reports active optional modules without claiming contract violation',()=>{expect(compareMinimalRepairs([...all(),row('inventory'),row('pm_schedules')])).toMatchObject({state:'additional_modules_active',extras:['inventory','pm_schedules']});});
 it('holds ambiguous, duplicated and inconsistent module observations',()=>{for(const modules of [[...all(),row('repairs')],[...all(),{...row('inventory'),requiresReview:true,operational:false}],[...all(),{...row('tools'),licensed:false}]])expect(compareMinimalRepairs(modules).state).toBe('review_required');});
 it('does not classify an empty or partial catalog as ready',()=>{expect(compareMinimalRepairs([]).state).toBe('incomplete');expect(compareMinimalRepairs([row('core')]).required.filter(m=>m.state==='unavailable')).toHaveLength(4);});
});
