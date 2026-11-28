/** Engineering evidence review records are human attestations, not machine safety certification. */
export const visualRoutes=['photo-2d','site-scan','oem-cad'] as const;
export type VisualRoute=typeof visualRoutes[number];
export const visualRouteLabels:Record<VisualRoute,string>={
  'photo-2d':'Verified photos / 2D references',
  'site-scan':'Approved as-built 3D scan',
  'oem-cad':'Licensed OEM CAD',
};
export const evidenceScopes=['identity','location','hierarchy','parameters','visuals','production','pm','repairs'] as const;
export type EvidenceScope=typeof evidenceScopes[number];
export const evidenceScopeLabels:Record<EvidenceScope,string>={
  identity:'Installed nameplate and machine identity',location:'Installed location',
  hierarchy:'Technical hierarchy and part identification',parameters:'Approved parameters and limits',
  visuals:'Visual source and linked components',production:'Witnessed production and meter workflow',
  pm:'Witnessed calendar / meter PM and inspections',repairs:'Witnessed repair, stores and work-order closure',
};
export interface EvidenceSubmission {
  route:VisualRoute;
  evidenceIds:string[];
  scopes:EvidenceScope[];
  reference:string;
  limitations:string;
}
export interface EvidenceRecord extends EvidenceSubmission {
  revision:string;
  fingerprint:string;
  submittedBy:string;
  submittedAt:string;
  reviewedBy?:string;
  reviewedAt?:string;
  reviewNote?:string;
  revokedBy?:string;
  revokedAt?:string;
  revocationReason?:string;
}
export type EvidenceStatus='none'|'pending'|'approved'|'rejected'|'revoked'|'stale';
export interface EvidenceOption {
  id:string; title:string; route:VisualRoute; description:string;
}
export interface EvidenceReviewResponse {
  asset:{id:string;manufacturer:string|null;model:string|null;serialNumber:string|null};
  status:EvidenceStatus; latestEventId:string|null;
  record:EvidenceRecord|null;
  options:EvidenceOption[];
  canReview:boolean;
  history:{id:string;action:string;actor:string;at:string;record:EvidenceRecord}[];
}
const isIn=<T extends readonly string[]>(options:T,value:unknown):value is T[number]=>
  typeof value==='string'&&(options as readonly string[]).includes(value);
const clean=(x:unknown,min:number,max:number)=>{
  if(typeof x!=='string'||x.trim().length<min||x.trim().length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x))
    throw new Error('Provide a bounded, meaningful evidence reference or review note');
  return x.trim();
};
export function validateEvidenceSubmission(value:Record<string,unknown>):EvidenceSubmission{
  if(!isIn(visualRoutes,value.route))throw new Error('Select a visual evidence route');
  if(!Array.isArray(value.evidenceIds)||!value.evidenceIds.length||value.evidenceIds.length>12||
    value.evidenceIds.some(x=>typeof x!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(x)))
    throw new Error('Select one to twelve registered evidence records');
  const evidenceIds=[...new Set(value.evidenceIds as string[])].sort();
  if(value.route!=='photo-2d'&&evidenceIds.length!==1)throw new Error('Select exactly one approved 3D revision');
  if(!Array.isArray(value.scopes)||value.scopes.length>evidenceScopes.length||
    !value.scopes.every(x=>isIn(evidenceScopes,x))||
    !value.scopes.includes('identity')||!value.scopes.includes('visuals'))
    throw new Error('Review must include machine identity and visual evidence; select only witnessed additional scopes');
  return {route:value.route,evidenceIds,scopes:evidenceScopes.filter(x=>(value.scopes as string[]).includes(x)),
    reference:clean(value.reference,12,2000),limitations:clean(value.limitations,12,2000)};
}
export function validateEvidenceReviewNote(value:unknown){return clean(value,12,2000);}
export function canSubmitEvidence(status:EvidenceStatus){return ['none','rejected','revoked','stale'].includes(status);}
export function canApproveEvidence(status:EvidenceStatus,submittedBy:string,actor:string){
  return status==='pending'&&submittedBy!==actor;
}
/** Only a user-initiated external public search. No serial, plant, asset tag or confidential evidence. */
export function publicEngineeringSearches(manufacturer:string|null,model:string|null){
  const identity=[manufacturer,model].map(v=>v?.trim()).filter(Boolean).join(' ');
  if(!manufacturer?.trim()||!model?.trim())return [];
  return [
    {label:'Manufacturer documentation',query:identity+' official manual parts catalogue'},
    {label:'CAD / assembly drawing',query:identity+' STEP CAD assembly drawing manufacturer'},
    {label:'Component catalogues',query:identity+' spare parts exploded diagram'},
  ].map(x=>({label:x.label,url:'https://www.google.com/search?q='+encodeURIComponent(x.query)}));
}
