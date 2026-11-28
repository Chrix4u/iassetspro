import {describe,it,expect} from 'vitest';
import {validateEvidenceSubmission,canApproveEvidence,canSubmitEvidence,publicEngineeringSearches,validateEvidenceReviewNote} from '@/lib/assets/machine-engineering-evidence';
const base={route:'photo-2d',evidenceIds:['photo-a','photo-b','photo-a'],scopes:['identity','visuals','hierarchy'],
 reference:'Witnessed nameplate and actual photo marker records.',limitations:'Inaccessible bottom and concealed parts not accepted.'};
describe('machine engineering evidence review',()=>{
 it('accepts limited photo evidence without OEM CAD and normalizes selected records',()=>{
   expect(validateEvidenceSubmission(base)).toMatchObject({route:'photo-2d',evidenceIds:['photo-a','photo-b'],scopes:['identity','hierarchy','visuals']});
 });
 it('rejects unknown routes, unsupported scopes, empty evidence and multiple CAD revisions',()=>{
   for(const change of [{route:'ai-render'},{scopes:['identity','visuals','all']},{scopes:['visuals']},{evidenceIds:[]},
    {evidenceIds:['../secret']},{route:'site-scan'},{route:'oem-cad'},{reference:'short'},{limitations:''}]){
     expect(()=>validateEvidenceSubmission({...base,...change})).toThrow();
   }
   expect(validateEvidenceSubmission({...base,route:'oem-cad',evidenceIds:['cad-a']}).route).toBe('oem-cad');
 });
 it('keeps maker and checker separate, and never reapproves revoked evidence',()=>{
   expect(canApproveEvidence('pending','a','a')).toBe(false);
   expect(canApproveEvidence('pending','a','b')).toBe(true);
   for(const s of ['approved','revoked','stale','rejected','none'] as const)expect(canApproveEvidence(s,'a','b')).toBe(false);
   expect(canSubmitEvidence('approved')).toBe(false);
   expect(canSubmitEvidence('pending')).toBe(false);
   expect(canSubmitEvidence('stale')).toBe(true);
   expect(()=>validateEvidenceReviewNote('')).toThrow();
 });
 it('produces only explicit public search links for manufacturer/model',()=>{
   expect(publicEngineeringSearches(null,'Model X')).toEqual([]);
   const links=publicEngineeringSearches('OEM & Co','MX 200');
   expect(links).toHaveLength(3);
   for(const link of links){
     const u=new URL(link.url);
     expect(u.origin).toBe('https://www.google.com');
     expect(u.searchParams.get('q')).toContain('OEM & Co MX 200');
   }
 });
});
