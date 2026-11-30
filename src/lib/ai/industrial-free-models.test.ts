import {describe,it,expect} from 'vitest';
import {chooseGeminiFreeTextModel,defaultProfiles,stageGeminiAdvanced,geminiCatalogueCandidates} from './industrial-profiles';
describe('free-tier-oriented Gemini selection',()=>{
 it('prefers current listed Flash-Lite over older eligible models',()=>{expect(chooseGeminiFreeTextModel([{id:'gemini-2.5-flash-lite'},{id:'gemini-3.5-flash-lite'}])).toBe('gemini-3.5-flash-lite');expect(chooseGeminiFreeTextModel([{id:'gemini-3.1-flash-lite'},{id:'gemini-2.5-flash-lite'}])).toBe('gemini-3.1-flash-lite');});
 it('permits older Flash-Lite only when listed',()=>{expect(chooseGeminiFreeTextModel([{id:'gemini-2.5-flash-lite'}])).toBe('gemini-2.5-flash-lite');});
 it('never chooses a deprecated alias, speculative model, image or pro automatically',()=>{expect(chooseGeminiFreeTextModel([{id:'gemini-2.5-flash'},{id:'gemini-9-flash-lite'},{id:'gemini-3.1-flash-lite-image'},{id:'gemini-3.1-pro-preview'}])).toBeNull();expect(chooseGeminiFreeTextModel([])).toBeNull();});
});

describe('advanced catalogue staging',()=>{
 it('fails closed without a known listed text model',()=>{expect(stageGeminiAdvanced(defaultProfiles(),[{id:'gemini-3-pro-image'},{id:'gemini-3.8-flash'}])).toBeNull();});
 it('stages only listed models, disables missing image routes and never selects fallback',()=>{const prior=defaultProfiles();prior.fallback={provider:'zai-api',model:'glm-5.3',dailyLimit:3,monthlyLimit:10};const next=stageGeminiAdvanced(prior,[{id:'gemini-3.5-flash-lite'},{id:'gemini-3-pro-image'}])!;expect(next.intelligence.model).toBe('gemini-3.5-flash-lite');expect(next.image.model).toBe('gemini-3-pro-image');expect(next.economyImage.provider).toBe('disabled');expect(next.fallback.provider).toBe('disabled');expect(prior.fallback.provider).toBe('zai-api');});
 it('separates image candidates and excludes obvious non-text model families',()=>{const models=['gemini-3.5-flash-lite','gemini-3-pro-image','gemini-3.5-transcribe','gemini-omni-1.2-flash','gemini-3.8-flash-tts'].map(id=>({id}));expect(geminiCatalogueCandidates('vision',models)).toEqual(['gemini-3.5-flash-lite']);expect(geminiCatalogueCandidates('image',models)).toEqual(['gemini-3-pro-image']);});
});
