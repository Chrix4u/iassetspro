import type { VendorCustomer } from './vendor-customer-registry';
import {canInspectCustomer,type VendorConsoleOperator} from './vendor-console-operators';
import type {inspectVendorCustomer} from './vendor-customer-inspection';
import type {VendorRenewalRequest} from './vendor-customer-renewals';
import {parseVendorManifest,type VendorManifest,type VendorModuleRow} from './vendor-entitlement-plan';
import {parseModuleRenewalRequest,buildRenewalRequestItems} from './module-renewal-request';

const prefix='RENEWAL-';
export function renewalReference(id:string,anchor:Date){return prefix+id+'-'+anchor.getTime();}
export function parseRenewalReference(reference:string){
 if(!reference.startsWith(prefix))return null;
 const m=/^RENEWAL-([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})-([0-9]{13})$/.exec(reference);
 if(!m)throw Error('Invalid customer renewal reference');
 return {id:m[1],anchor:new Date(Number(m[2]))};
}
export function extendUtc(start:Date,months:number){
 const date=new Date(start),day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
 const last=new Date(date);last.setUTCMonth(last.getUTCMonth()+1,0);date.setUTCDate(Math.min(day,last.getUTCDate()));return date.toISOString();
}
function proposedChanges(r:VendorRenewalRequest,anchor:Date){
 if(r.status!=='pending'||anchor.getTime()<Date.parse(r.createdAt))throw Error('Renewal is not pending or anchor is stale');
 parseModuleRenewalRequest({requestId:r.id,months:r.months,moduleIds:r.items.map(i=>i.moduleId)});
 return r.items.map(i=>({code:i.code,action:'grant' as const,validFrom:i.validFrom,validUntil:extendUtc(new Date(Math.max(Date.parse(i.validUntil),anchor.getTime())),r.months)})).sort((a,b)=>a.code.localeCompare(b.code));
}
export function createCustomerRenewalDraft(customer:VendorCustomer,operator:VendorConsoleOperator,snapshot:Awaited<ReturnType<typeof inspectVendorCustomer>>,r:VendorRenewalRequest,now=new Date()){
 const actorId=operator.requesterActors?.[customer.id];
 if(customer.profile!=='full'||!actorId||!Object.hasOwn(operator.requesterActors??{},customer.id)||!canInspectCustomer(operator,customer.id)||snapshot.customer.id!==customer.id||snapshot.customer.companyId!==customer.companyId||snapshot.customer.database!==customer.database)throw Error('Protected renewal review unavailable');
 for(const item of r.items){
  const m=snapshot.modules.find(x=>x.code===item.code);
  if(!m||m.core||!m.allowed||m.requiresReview||m.validFrom?.toISOString()!==item.validFrom||m.validUntil?.toISOString()!==item.validUntil)throw Error('Module changed since customer request');
 }
 const manifest=parseVendorManifest({database:customer.database,companyId:customer.companyId,actorId,reference:renewalReference(r.id,now),changes:proposedChanges(r,now)});
 return {draftOnly:true,customerId:customer.id,environment:customer.environment,requestedBy:operator.id,manifest};
}
/** Worker validates exact requested grant state and signed term before any entitlement write. */
export function validateCustomerRenewalManifest(manifest:VendorManifest,r:VendorRenewalRequest,rows:VendorModuleRow[],now=new Date()){
 const ref=parseRenewalReference(manifest.reference);
 if(!ref||ref.id!==r.id||ref.anchor>now||now.getTime()-ref.anchor.getTime()>86400000)throw Error('Customer renewal review expired');
 const observed=buildRenewalRequestItems(r.items.map(i=>i.moduleId),rows.map(x=>({...x,isCore:false})));
 if(JSON.stringify(observed)!==JSON.stringify(r.items))throw Error('Module changed since customer request');
 if(JSON.stringify(manifest.changes)!==JSON.stringify(proposedChanges(r,ref.anchor)))throw Error('Exact renewal term and module set required');
}
