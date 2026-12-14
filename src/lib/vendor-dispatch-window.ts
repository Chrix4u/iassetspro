/** An independently established maintenance window gates scheduled dispatch.
 * It is operational evidence, not a substitute for the signed approval.
 */
const iso=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
export function validateDispatchWindow(raw:unknown,customerId:string,release:string,now=new Date()){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Reviewed dispatch window required');
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==5||r.version!==1||r.customerId!==customerId||r.release!==release||
  !/^[A-Za-z0-9_-]{1,63}$/.test(customerId)||!/^[a-f0-9]{40}$/.test(release)||
  !iso(r.opensAt)||!iso(r.closesAt)||!Number.isFinite(now.getTime()))throw new Error('Exact dispatch window target required');
 const opens=Date.parse(r.opensAt),closes=Date.parse(r.closesAt);
 if(closes<=opens||closes-opens>4*3600000||now.getTime()<opens||now.getTime()>=closes)throw new Error('Dispatch window closed or invalid');
 return {version:1 as const,customerId,release,opensAt:r.opensAt,closesAt:r.closesAt};
}
