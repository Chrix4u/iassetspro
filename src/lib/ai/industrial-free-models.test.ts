import {describe,it,expect} from 'vitest';
import {chooseGeminiFreeTextModel} from './industrial-profiles';
describe('free-tier-oriented Gemini selection',()=>{
 it('prefers current listed Flash-Lite over older eligible models',()=>{expect(chooseGeminiFreeTextModel([{id:'gemini-2.5-flash-lite'},{id:'gemini-3.5-flash-lite'}])).toBe('gemini-3.5-flash-lite');expect(chooseGeminiFreeTextModel([{id:'gemini-3.1-flash-lite'},{id:'gemini-2.5-flash-lite'}])).toBe('gemini-3.1-flash-lite');});
 it('permits older Flash-Lite only when listed',()=>{expect(chooseGeminiFreeTextModel([{id:'gemini-2.5-flash-lite'}])).toBe('gemini-2.5-flash-lite');});
 it('never chooses a deprecated alias, speculative model, image or pro automatically',()=>{expect(chooseGeminiFreeTextModel([{id:'gemini-2.5-flash'},{id:'gemini-9-flash-lite'},{id:'gemini-3.1-flash-lite-image'},{id:'gemini-3.1-pro-preview'}])).toBeNull();expect(chooseGeminiFreeTextModel([])).toBeNull();});
});
