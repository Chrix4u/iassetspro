/** Offline, reviewed owner credential recovery staging; no live registry mutation. */
import {createHash,randomBytes} from 'node:crypto';
import {parseConsoleOperators} from './vendor-console-operators';
const sha=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex');
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,63}$/.test(v);
const reference=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export function prepareOwnerPasswordRecovery(baseline:Buffer,operatorId:string,approvalReference:string){
 if(!identifier(operatorId)||!reference(approvalReference)||baseline.length>262144)throw new Error('Reviewed recovery identity and reference required');
 const raw=JSON.parse(baseline.toString('utf8')),operators=parseConsoleOperators(raw),operator=operators.find(o=>o.id===operatorId);
 if(!operator)throw new Error('Unknown operator');
 // Reuse the existing high-entropy owner credential scheme; never change entitlements or MFA generation.
 const password=randomBytes(32).toString('hex'),tokenHash=sha(password);
 if(operators.some(o=>o.tokenHash===tokenHash))throw new Error('Unexpected credential collision');
 const next={...raw,operators:raw.operators.map((o:{id:string;tokenHash:string})=>o.id===operatorId?{...o,tokenHash}:o)};
 parseConsoleOperators(next);
 const bytes=Buffer.from(JSON.stringify(next,null,2)+'\n');
 const body={version:1,operatorId,approvalReference,baselineSha256:sha(baseline),candidateSha256:sha(bytes),mfaGenerationPreserved:operator.mfaGeneration??null,credentialOnly:true};
 const review={...body,reviewDigest:sha(JSON.stringify(body))};
 return {review,bytes,delivery:{version:1,operatorId,password,mfaStillRequired:!!operator.mfaGeneration}};
}
