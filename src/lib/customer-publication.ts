import {createHash} from 'node:crypto';
import {isIPv4} from 'node:net';
import type {CustomerInstallationPlan} from './customer-installation-plan';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const sha256=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const cfId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const dnsName=(v:unknown):v is string=>typeof v==='string'&&v.length<=253&&v.includes('.')&&v.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s));
export type PublicationPolicy={version:1;zoneId:string;zoneName:string;originIPv4:string;startupDigest:string;recoveryEvidenceDigest:string;approvalReference:string};
export type PublicationRecord={id:string;name:string;type:string;content:string;proxied:boolean;ttl:number};
export type OriginEvidence={installationId:string;buildVersion:string;status:string;database:string;cache:string;redis:string;firstAdminClosed:boolean;constantsReady:boolean};
export type PublicationOperations={
 zone:()=>Promise<{id:string;name:string;status:string}>;
 sslMode:()=>Promise<string>;
 records:()=>Promise<PublicationRecord[]>;
 origin:()=>Promise<OriginEvidence>;
 create:(record:{type:'A';name:string;content:string;proxied:true;ttl:1;comment:string})=>Promise<PublicationRecord>;
};
export function parsePublicationPolicy(raw:unknown,plan:CustomerInstallationPlan,approvedZone:string):PublicationPolicy{
 if(!record(raw)||!exact(raw,['version','zoneId','zoneName','originIPv4','startupDigest','recoveryEvidenceDigest','approvalReference'])||raw.version!==1||!cfId(raw.zoneId)||!dnsName(raw.zoneName)||raw.zoneName!==approvedZone||!plan.allocation.hostname.endsWith('.'+raw.zoneName)||typeof raw.originIPv4!=='string'||!isIPv4(raw.originIPv4)||!sha256(raw.startupDigest)||!sha256(raw.recoveryEvidenceDigest)||typeof raw.approvalReference!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(raw.approvalReference))throw new Error('Explicit reviewed publication policy required');
 const [a,b,c]=raw.originIPv4.split('.').map(Number);
 if(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||a===100&&b>=64&&b<=127||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113)throw new Error('Public IPv4 origin required');
 return {version:1,zoneId:raw.zoneId,zoneName:raw.zoneName,originIPv4:raw.originIPv4,startupDigest:raw.startupDigest,recoveryEvidenceDigest:raw.recoveryEvidenceDigest,approvalReference:raw.approvalReference};
}
export function reviewPublication(plan:CustomerInstallationPlan,policy:PublicationPolicy){
 const a=plan.allocation;
 const intended={type:'A' as const,name:a.hostname,content:policy.originIPv4,proxied:true as const,ttl:1 as const,comment:'iAssetsPro customer '+a.customerId+' release '+a.release};
 const body={version:1,planDigest:plan.digest,release:a.release,customerId:a.customerId,policy,intended};
 return {...body,publicationDigest:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}
/** Create-only DNS; never modifies existing records or zone-wide settings. */
export async function executePublication(plan:CustomerInstallationPlan,policy:PublicationPolicy,mode:'--preview'|'--apply',ops:PublicationOperations,approved?:string){
 const review=reviewPublication(plan,policy);
 if(mode!=='--preview'&&mode!=='--apply'||mode==='--apply'&&approved!==review.publicationDigest)throw new Error('Exact reviewed publication digest required');
 const zone=await ops.zone();
 if(zone.id!==policy.zoneId||zone.name!==policy.zoneName||zone.status!=='active'||await ops.sslMode()!=='strict')throw new Error('Exact active zone and existing Full (strict) TLS policy required');
 const existing=await ops.records();
 if(existing.length!==0)throw new Error('Hostname already has records; no overwrite or automatic adoption');
 const origin=await ops.origin();
 if(origin.installationId!==review.customerId||origin.buildVersion!==review.release||origin.status!=='healthy'||origin.database!=='healthy'||origin.cache!=='healthy'||origin.redis!=='healthy'||origin.firstAdminClosed!==true||origin.constantsReady!==true)throw new Error('Trusted origin HTTPS, exact release and closed first-run setup required');
 if(mode==='--preview')return {...review,status:'publication_review' as const};
 const match=(r:PublicationRecord)=>cfId(r.id)&&r.name===review.intended.name&&r.type==='A'&&r.content===review.intended.content&&r.proxied===true&&r.ttl===1;
 let created:PublicationRecord;
 try{created=await ops.create(review.intended);}catch{throw new Error('DNS write outcome uncertain; reconcile provider state manually; do not retry');}
 if(!match(created))throw new Error('DNS creation response differs from review; reconcile manually');
 let after:PublicationRecord[];
 try{after=await ops.records();}catch{throw new Error('DNS created but readback unavailable; reconcile manually');}
 if(after.length!==1||!match(after[0])||after[0].id!==created.id)throw new Error('DNS readback differs from review; reconcile manually');
 return {...review,status:'proxied_dns_created' as const,recordId:created.id};
}

/** Public HTTPS acceptance is distinct from successful provider record creation. Never changes DNS. */
export async function verifyPublishedCustomer(plan:CustomerInstallationPlan,policy:PublicationPolicy,ops:PublicationOperations,edge:()=>Promise<OriginEvidence>,approved:string){
 const review=reviewPublication(plan,policy);
 if(approved!==review.publicationDigest)throw new Error('Exact reviewed publication digest required');
 const zone=await ops.zone();
 if(zone.id!==policy.zoneId||zone.name!==policy.zoneName||zone.status!=='active'||await ops.sslMode()!=='strict')throw new Error('Reviewed zone or TLS policy differs');
 const records=await ops.records(),r=records[0];
 if(records.length!==1||!cfId(r.id)||r.type!=='A'||r.name!==review.intended.name||r.content!==review.intended.content||r.proxied!==true||r.ttl!==1)throw new Error('Exact proxied DNS record required');
 for(const check of [ops.origin,edge]){
  const h=await check();
  if(h.installationId!==review.customerId||h.buildVersion!==review.release||h.status!=='healthy'||h.database!=='healthy'||h.cache!=='healthy'||h.redis!=='healthy'||h.firstAdminClosed!==true||h.constantsReady!==true)throw new Error('Origin or public HTTPS customer readiness differs');
 }
 return {...review,status:'public_https_verified' as const,recordId:r.id};
}
