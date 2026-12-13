import { parseVendorManifest } from './vendor-entitlement-plan';
import type { VendorCustomer } from './vendor-customer-registry';
import { canInspectCustomer, type VendorConsoleOperator } from './vendor-console-operators';
import type { inspectVendorCustomer } from './vendor-customer-inspection';
type Snapshot=Awaited<ReturnType<typeof inspectVendorCustomer>>;
export function createLicenseDraft(customer:VendorCustomer,operator:VendorConsoleOperator,snapshot:Snapshot,form:URLSearchParams,now=new Date()){
 const actorId=operator.requesterActors?.[customer.id];
 if(!Object.hasOwn(operator.requesterActors??{},customer.id)||!canInspectCustomer(operator,customer.id)||!actorId||customer.profile!=='full'||snapshot.customer.id!==customer.id||snapshot.customer.companyId!==customer.companyId||snapshot.customer.database!==customer.database||snapshot.customer.environment!==customer.environment||snapshot.customer.hostname!==customer.hostname)throw new Error('License request unavailable');
 const allowed=new Set(['module','action','reference','validFrom','validUntil']);
 if([...form.keys()].some(k=>!allowed.has(k))||['action','reference','validFrom','validUntil'].some(k=>form.getAll(k).length>1))throw new Error('Invalid draft fields');
 const codes=form.getAll('module'),action=form.get('action');
 if(!codes.length||codes.length>100||new Set(codes).size!==codes.length||!['grant','renew','revoke'].includes(action??''))throw new Error('Select modules and action');
 const selectable=new Set(snapshot.modules.filter(m=>!m.core&&m.allowed&&!m.requiresReview).map(m=>m.code));
 if(codes.some(c=>!selectable.has(c)))throw new Error('Module unavailable for request');
 const from=form.get('validFrom'),until=form.get('validUntil');
 const utc=(v:string|null)=>{if(!v||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v))throw new Error('UTC date and time required');const d=new Date(v+':00.000Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,16)!==v)throw new Error('Invalid UTC date');return d.toISOString();};
 const changes=codes.map(code=>{
  if(action==='revoke')return {code,action};
  const validUntil=utc(until);
  if(Date.parse(validUntil)<=now.getTime())throw new Error('Expiry must be in the future');
  if(action==='renew'){
   const m=snapshot.modules.find(x=>x.code===code);
   if(!m?.validFrom||!m.validUntil||Date.parse(validUntil)<=m.validUntil.getTime())throw new Error('Renewal must extend an existing dated license');
   return {code,action:'grant',validFrom:m.validFrom.toISOString(),validUntil};
  }
  return {code,action:'grant',validFrom:utc(from),validUntil};
 });
 const raw={database:customer.database,companyId:customer.companyId,actorId,reference:form.get('reference'),changes};
 parseVendorManifest(raw);
 return {draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:operator.id,manifest:raw};
}
