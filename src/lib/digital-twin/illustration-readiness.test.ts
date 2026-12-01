import {describe,it,expect} from 'vitest';
import {describeIllustrationProfile} from './illustration-readiness';
describe('illustration configuration readiness',()=>{
 const base={dailyLimit:10,monthlyLimit:100,model:''};
 it('does not infer image access from text or disabled profiles',()=>expect(describeIllustrationProfile({...base,provider:'disabled'},true,'image')).toMatchObject({state:'disabled',entitlementVerified:false}));
 it('distinguishes configured credentials from entitlement',()=>expect(describeIllustrationProfile({...base,provider:'gemini',model:'gemini-image'},true,'image')).toMatchObject({state:'configured',resolutions:['1K','2K','4K'],entitlementVerified:false}));
 it('reports missing credentials without exposing them',()=>expect(describeIllustrationProfile({...base,provider:'openai',model:'gpt-image-1'},false,'economyImage')).toMatchObject({state:'missing-credential',resolutions:['1K'],referenceSupported:true,entitlementVerified:false}));
 it('keeps legacy generation separate from specialist authorization',()=>expect(describeIllustrationProfile({...base,provider:'legacy'},false,'image').state).toBe('legacy'));
 it('does not present image resolution as a vision capability',()=>expect(describeIllustrationProfile({...base,provider:'gemini'},true,'vision')).toMatchObject({resolutions:[],referenceSupported:false}));
});
