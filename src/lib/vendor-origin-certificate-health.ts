import {isIP} from 'node:net';
import {IASSETSPRO_PUBLIC_HOSTS,classifyPublicCertificate,probePublicCertificateAtAddress} from './vendor-public-certificate-health';
type Host=typeof IASSETSPRO_PUBLIC_HOSTS[number];
/** Explicit unicast IPv4 origin; refuse names, loopback, private, reserved and multicast addresses. */
export function validateOriginIPv4(value:unknown):string{
 if(typeof value!=='string'||isIP(value)!==4)throw new Error('Explicit IPv4 origin required');
 const [a,b,c]=value.split('.').map(Number);
 if(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19)||a===192&&b===0&&(c===0||c===2)||a===198&&b===51&&c===100||a===203&&b===0&&c===113)throw new Error('Public unicast origin required');
 return value;
}
export async function inspectOriginCertificates(raw:unknown,probe=probePublicCertificateAtAddress,now=new Date()){
 const originIPv4=validateOriginIPv4(raw);
 if(!Number.isFinite(now.getTime()))throw new Error('Valid observation time required');
 const targets=await Promise.all(IASSETSPRO_PUBLIC_HOSTS.map(async(host:Host)=>{
  try{return classifyPublicCertificate(host,await probe(host,originIPv4),now);}catch{return {hostname:host,status:'unavailable' as const};}
 }));
 return {version:1,observedAt:now.toISOString(),scope:'direct_origin_tls_leaf_only' as const,originIPv4,status:targets.every(t=>t.status==='healthy')?'healthy':'attention_required',trustedOriginConnections:targets.filter(t=>t.status!=='unavailable').length,publicEdgeVerified:false,applicationRoutingVerified:false,renewalPerformed:false,targets};
}
