import type {summarizeVendorModules} from './vendor-customer-registry';
export const MINIMAL_REPAIRS_MODULES=['core','modules','maintenance_requests','work_orders','repairs'] as const;
type Module=ReturnType<typeof summarizeVendorModules>[number];
type RequiredState='operational'|'not_licensed'|'activation_required'|'unavailable'|'review_required';
/** Compare the observed module projection with the minimal manual-machine Repairs baseline.
 * This is not contract verification, live route testing or witnessed workflow acceptance.
 */
export function compareMinimalRepairs(modules:readonly Module[]){
 const required=MINIMAL_REPAIRS_MODULES.map(code=>{
  const matches=modules.filter(m=>m.code===code),m=matches[0];
  let state:RequiredState;
  if(matches.length>1||m?.requiresReview)state='review_required';
  else if(!m||!m.allowed)state='unavailable';
  else if(!m.licensed||!m.vendorAuthorized)state=m.operational?'review_required':'not_licensed';
  else if(!m.operational)state='activation_required';
  else state='operational';
  return {code,state};
 });
 const known=new Set<string>(MINIMAL_REPAIRS_MODULES),extras=modules.filter(m=>!known.has(m.code)&&m.operational).map(m=>m.code).sort();
 const review=modules.filter(m=>m.requiresReview||modules.filter(n=>n.code===m.code).length>1||m.operational&&(!m.allowed||!m.licensed||!m.vendorAuthorized)).map(m=>m.code);
 const reviewCodes=[...new Set(review)].sort();
 const state=reviewCodes.length||required.some(m=>m.state==='review_required')?'review_required':required.some(m=>m.state!=='operational')?'incomplete':extras.length?'additional_modules_active':'matches_minimal_baseline';
 return {state,required,extras,reviewCodes};
}
