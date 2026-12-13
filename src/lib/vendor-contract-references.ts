/** Scoped read-only contract index. A generated request reference is not a signed contract. */
import {randomUUID} from 'node:crypto';
import type {VendorCustomer} from './vendor-customer-registry';
import type {RequestReceipt} from './vendor-request-ledger';
export type ContractReference={customerId:string;code:string;label:string;source?:'registered contract'|'recorded entitlement'};
export type ContractOption={code:string;label:string;source:'registered contract'|'recorded entitlement'|'saved request'};
const code=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export function parseContractReferences(raw:unknown,customers:readonly VendorCustomer[]):ContractReference[]{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid contract registry');
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==2||r.version!==1||!Array.isArray(r.contracts)||r.contracts.length>5000)throw new Error('Invalid contract registry');
 const known=new Set(customers.map(c=>c.id)),seen=new Set<string>();
 return r.contracts.map((v:unknown)=>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Invalid contract record');
  const row=v as Record<string,unknown>;
  if(!Object.keys(row).every(k=>['customerId','code','label','source'].includes(k))||(row.source!==undefined&&row.source!=='registered contract'&&row.source!=='recorded entitlement')||!code(row.customerId)||!known.has(row.customerId)||!code(row.code)||typeof row.label!=='string'||row.label.length<1||row.label.length>160||/[\x00-\x1f\x7f]/.test(row.label)||seen.has(row.code.toUpperCase()))throw new Error('Invalid or duplicate contract code');
  seen.add(row.code.toUpperCase());return {customerId:row.customerId,code:row.code,label:row.label,...(row.source?{source:row.source}:{})};
 });
}
export function contractOptions(customer:VendorCustomer,registry:readonly ContractReference[],receipts:readonly RequestReceipt[]):ContractOption[]{
 const options=new Map<string,ContractOption>();
 for(const c of registry)if(c.customerId===customer.id)options.set(c.code.toUpperCase(),{code:c.code,label:c.label,source:c.source??'registered contract'});
 const foreign=new Set(registry.filter(c=>c.customerId!==customer.id).map(c=>c.code.toUpperCase()));
 for(const r of receipts){
  const d=r.draft,c=d.manifest.reference,k=c.toUpperCase();
  if(d.customerId===customer.id&&d.environment===customer.environment&&d.manifest.database===customer.database&&d.manifest.companyId===customer.companyId&&!foreign.has(k)&&!options.has(k))options.set(k,{code:c,label:'Previously saved licensing request',source:'saved request'});
 }
 return [...options.values()].sort((a,b)=>a.code.localeCompare(b.code));
}
export function generatedRequestReference(customer:VendorCustomer,now=new Date()){
 return customer.id+'-REQ-'+now.getUTCFullYear()+'-'+randomUUID().replaceAll('-','').toUpperCase();
}
export function validateContractReference(reference:string|null,customer:VendorCustomer,registry:readonly ContractReference[]){
 if(!code(reference))throw new Error('Invalid contract reference');
 const registered=registry.find(c=>c.code.toUpperCase()===reference.toUpperCase());
 if(registered&&(registered.customerId!==customer.id||registered.code!==reference))throw new Error('Contract does not match installation');
 const generated=/^(.+)-REQ-\d{4}-[A-Fa-f0-9]{32}$/i.exec(reference);
 if(generated&&generated[1]!==customer.id)throw new Error('Request reference belongs to another installation');
}
