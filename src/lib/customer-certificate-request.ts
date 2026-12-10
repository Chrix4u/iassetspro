import {createHash} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';
export type CertificateRequest={version:1;email:string;purpose:'initial'|'renewal';previousFingerprint:string|null;approvalReference:string};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export function parseCertificateRequest(raw:unknown):CertificateRequest{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Certificate policy required');
 const r=raw as Record<string,unknown>;
 if(Object.keys(r).length!==5||r.version!==1||typeof r.email!=='string'||r.email.length>254||! /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(r.email)||!(r.purpose==='initial'&&r.previousFingerprint===null||r.purpose==='renewal'&&typeof r.previousFingerprint==='string'&&/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(r.previousFingerprint))||typeof r.approvalReference!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(r.approvalReference))throw new Error('Exact certificate request required');
 return {version:1,email:r.email,purpose:r.purpose as 'initial'|'renewal',previousFingerprint:r.previousFingerprint as string|null,approvalReference:r.approvalReference};
}
export function reviewCertificateRequest(plan:CustomerInstallationPlan,request:CertificateRequest){
 const a=plan.allocation,body={version:1,planDigest:plan.digest,hostname:a.hostname,customerId:a.customerId,request,ca:'https://acme-v02.api.letsencrypt.org/directory',challenge:'dns-01-cloudflare',certName:'iassetspro-'+a.customerId};
 return {...body,certificateRequestDigest:hash(JSON.stringify(body))};
}
export function certificateArguments(review:ReturnType<typeof reviewCertificateRequest>,root:string){
 if(!/^\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(root)||root.split('/').some(p=>p==='.'||p==='..'))throw new Error('Canonical private issuance directory required');
 return ['certonly','--config','/dev/null','--non-interactive','--agree-tos','--email',review.request.email,'--server',review.ca,'--dns-cloudflare','--dns-cloudflare-credentials',root+'/cloudflare-acme.ini','--dns-cloudflare-propagation-seconds','60','--config-dir',root+'/acme-config','--work-dir',root+'/acme-work','--logs-dir',root+'/acme-logs','--cert-name',review.certName,'--key-type','ecdsa','-d',review.hostname];
}
export function requireRenewalWindow(review:ReturnType<typeof reviewCertificateRequest>,observed:{fingerprint:string;expiresAt:string}|null,now=new Date()){
 if(review.request.purpose==='initial'){if(observed)throw new Error('Initial certificate already exists');return;}
 if(!observed||observed.fingerprint!==review.request.previousFingerprint||!Number.isFinite(Date.parse(observed.expiresAt))||Date.parse(observed.expiresAt)>now.getTime()+30*86400000)throw new Error('Reviewed renewal certificate and renewal window required');
}
