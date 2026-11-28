import {describe,it,expect} from 'vitest';
import {normalizeNameplateCandidate} from '@/lib/ai/nameplate-candidates';
describe('machine nameplate candidate normalization',()=>{
 it('preserves observed candidate values and never fills unknown fields',()=>{
  const raw={manufacturer:{value:' Example Motors ',observation:'Visible printed plate',visible:true},model:{value:'M-100',observation:'Model line',visible:true},serialNumber:{value:'guessed serial',observation:'Not visible',visible:false},yearManufactured:{value:'unknown',observation:'Not readable',visible:true},untrusted:'ignored'};
  const result=normalizeNameplateCandidate(JSON.stringify(raw));
  expect(result.manufacturer).toEqual({value:'Example Motors',observation:'Visible printed plate'});
  expect(result.model?.value).toBe('M-100');expect(result.serialNumber).toBeNull();expect(result.yearManufactured).toBeNull();expect(result.name).toBeNull();
  expect(result).not.toHaveProperty('untrusted');
 });
 it('rejects invalid JSON and does not accept malformed or unsafe values',()=>{
  expect(()=>normalizeNameplateCandidate('not json')).toThrow();
  const result=normalizeNameplateCandidate(JSON.stringify({manufacturer:{value:'<unknown>',visible:'true',observation:'untrusted'},yearManufactured:{value:'9999',visible:true,observation:'not valid'},serialNumber:{value:'first\nsecond',visible:true,observation:'bad'}}));
  expect(result.manufacturer).toBeNull();expect(result.yearManufactured).toBeNull();expect(result.serialNumber).toBeNull();
 });
});
