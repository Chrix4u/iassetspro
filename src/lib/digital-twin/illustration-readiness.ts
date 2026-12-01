import type {SpecialistProfile} from '@/lib/ai/industrial-profiles';
export type IllustrationReadiness={provider:string;model:string;state:'disabled'|'legacy'|'missing-credential'|'configured';resolutions:readonly ('1K'|'2K'|'4K')[];referenceSupported:boolean;entitlementVerified:false};
export function describeIllustrationProfile(profile:SpecialistProfile,credential:boolean,cap:'image'|'economyImage'|'vision'):IllustrationReadiness{
 const state=profile.provider==='disabled'?'disabled':profile.provider==='legacy'?'legacy':credential?'configured':'missing-credential';
 return {provider:profile.provider,model:profile.model,state,resolutions:cap==='vision'?[]:profile.provider==='gemini'?['1K','2K','4K']:['1K'],referenceSupported:cap!=='vision'&&(profile.provider==='gemini'||profile.provider==='openai'&&profile.model.startsWith('gpt-image')),entitlementVerified:false};
}
