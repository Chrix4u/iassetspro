import {describe,it,expect} from 'vitest';
import {withExecutorLifecycle} from '../vendor-executor-lifecycle';
function fixture(fail?:string){
 const events:string[]=[];
 const step=(name:string)=>async()=>{events.push(name);if(name===fail)throw Error(name);};
 return {events,deps:{record:step('record'),open:step('open'),close:step('close'),verifyClosed:step('verify'),clear:step('clear')},work:step('work')};
}
describe('executor lifecycle',()=>{
 it('records before opening and verifies closure before clearing',async()=>{
  const f=fixture();await withExecutorLifecycle(f.deps,f.work);
  expect(f.events).toEqual(['record','open','work','close','verify','clear']);
 });
 for(const stage of ['open','work','close','verify','record']){
  it('fails safely at '+stage,async()=>{
   const f=fixture(stage);await expect(withExecutorLifecycle(f.deps,f.work)).rejects.toThrow(stage);
   if(stage==='record')expect(f.events).toEqual(['record']);
   else if(stage==='open'||stage==='work')expect(f.events.slice(-3)).toEqual(['close','verify','clear']);
   else expect(f.events).not.toContain('clear');
  });
 }
});
