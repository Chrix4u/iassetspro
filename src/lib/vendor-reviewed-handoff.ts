import { createHash } from 'node:crypto';
import { parseRequestReceipt } from './vendor-request-ledger';
import { parseVendorManifest } from './vendor-entitlement-plan';
import { parseApprovalPayload, approvalSigningBytes } from './vendor-license-approval';
import type { VendorCustomer } from './vendor-customer-registry';
import type { InspectionEndpoint } from './vendor-inspection-target';

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Offline preparation only. A preview is not approval and the digest is rechecked on apply. */
export function prepareReviewedHandoff(receiptInput:unknown, previewInput:unknown, customer:VendorCustomer, endpoint:Pick<InspectionEndpoint,'customerId'|'host'|'port'|'database'>, now:Date, lifetimeMinutes=60){
 const receipt=parseRequestReceipt(receiptInput);
 const draft=receipt.draft, manifest=parseVendorManifest(draft.manifest);
 if(customer.profile!=='full'||draft.customerId!==customer.id||draft.environment!==customer.environment||manifest.database!==customer.database||manifest.companyId!==customer.companyId||endpoint.customerId!==customer.id||endpoint.database!==customer.database)throw new Error('Request target mismatch');
 if(!Number.isFinite(now.getTime())||now.getTime()<Date.parse(receipt.createdAt)||!Number.isInteger(lifetimeMinutes)||lifetimeMinutes<1||lifetimeMinutes>1440)throw new Error('Invalid review lifetime');
 if(!object(previewInput)||previewInput.mode!=='--preview'||!object(previewInput.company)||previewInput.company.id!==customer.companyId||!Array.isArray(previewInput.entries)||!object(previewInput.manifest)||typeof previewInput.digest!=='string')throw new Error('Reviewed preview required');
 // The preview contains the internal normalized manifest (including null revoke dates),
 // whereas the approval payload must retain the original strict external manifest.
 if(JSON.stringify(previewInput.manifest)!==JSON.stringify(manifest))throw new Error('Preview manifest mismatch');
 if(previewInput.entries.length!==manifest.changes.length||previewInput.entries.some((entry,i)=>!object(entry)||entry.code!==manifest.changes[i].code||!object(entry.next)||entry.next.isSystemLicensed!==(manifest.changes[i].action==='grant')||entry.next.validFrom!==manifest.changes[i].validFrom||entry.next.validUntil!==manifest.changes[i].validUntil))throw new Error('Preview module changes mismatch');
 const digest=createHash('sha256').update(JSON.stringify({manifest:previewInput.manifest,entries:previewInput.entries})).digest('hex');
 if(digest!==previewInput.digest)throw new Error('Preview digest mismatch');
 const payload={version:2 as const,requestId:receipt.id,customerId:customer.id,environment:customer.environment,hostname:customer.hostname,databaseHost:endpoint.host,databasePort:endpoint.port,manifest:draft.manifest,planDigest:digest,issuedAt:now.toISOString(),expiresAt:new Date(now.getTime()+lifetimeMinutes*60000).toISOString()};
 parseApprovalPayload(payload);
 return {payload,signingFingerprint:createHash('sha256').update(approvalSigningBytes(payload)).digest('hex')};
}
