import { createHash, timingSafeEqual } from 'node:crypto';
export type VendorConsoleOperator={id:string;tokenHash:string;customers:'all'|string[];requesterActors?:Record<string,string>;reviewCustomers?:string[];commercialCustomers?:string[];commercialRequestCustomers?:string[];commercialCatalog?:true;mfaGeneration?:string;passwordManagement?:true;passwordVerifier?:{salt:string;verifier:string}};
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,63}$/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function parseConsoleOperators(value:unknown):VendorConsoleOperator[]{
 if(!object(value)||Object.keys(value).some(k=>!['version','operators'].includes(k))||value.version!==1||!Array.isArray(value.operators)||value.operators.length<1||value.operators.length>100)throw new Error('Invalid console operator registry');
 const ids=new Set<string>(),hashes=new Set<string>();
 return value.operators.map((row:unknown)=>{
  if(!object(row)||Object.keys(row).some(k=>!['id','tokenHash','customers','requesterActors','reviewCustomers','commercialCustomers','commercialRequestCustomers','commercialCatalog','mfaGeneration','passwordManagement'].includes(k))||!identifier(row.id)||typeof row.tokenHash!=='string'||!/^[a-f0-9]{64}$/.test(row.tokenHash)||!(row.customers==='all'||Array.isArray(row.customers)&&row.customers.length>0&&row.customers.length<=1000&&row.customers.every(identifier)&&new Set(row.customers).size===row.customers.length))throw new Error('Invalid console operator');
  const actors=row.requesterActors;
  if(actors!==undefined&&(!object(actors)||Object.keys(actors).length>1000||Object.entries(actors).some(([k,v])=>!identifier(k)||!identifier(v)||!((row.customers==='all')||(Array.isArray(row.customers)&&row.customers.includes(k))))))throw new Error('Invalid requester scope');
  const review=row.reviewCustomers;
  if(review!==undefined&&(!Array.isArray(review)||review.length>1000||new Set(review).size!==review.length||review.some(k=>!identifier(k)||!(row.customers==='all'||Array.isArray(row.customers)&&row.customers.includes(k)))))throw new Error('Invalid reviewer scope');
  const commercial=row.commercialCustomers;
  if(commercial!==undefined&&(!Array.isArray(commercial)||commercial.length>1000||new Set(commercial).size!==commercial.length||commercial.some(k=>!identifier(k)||!(row.customers==='all'||Array.isArray(row.customers)&&row.customers.includes(k)))))throw new Error('Invalid commercial scope');
  const commercialRequests=row.commercialRequestCustomers;
  if(commercialRequests!==undefined&&(!Array.isArray(commercialRequests)||commercialRequests.length>1000||new Set(commercialRequests).size!==commercialRequests.length||commercialRequests.some(k=>!identifier(k)||!Array.isArray(commercial)||!commercial.includes(k))))throw new Error('Invalid commercial requester scope');
  if(row.commercialCatalog!==undefined&&(row.commercialCatalog!==true||row.customers!=='all'||!Array.isArray(commercial)||commercial.length===0))throw new Error('Explicit global catalog scope required');
  if(row.mfaGeneration!==undefined&&(typeof row.mfaGeneration!=='string'||! /^[a-f0-9]{32}$/.test(row.mfaGeneration)))throw new Error('Invalid MFA generation');
  if(row.passwordManagement!==undefined&&row.passwordManagement!==true)throw new Error('Invalid password management policy');
  if(ids.has(row.id)||hashes.has(row.tokenHash))throw new Error('Duplicate operator or credential');ids.add(row.id);hashes.add(row.tokenHash);
  return {id:row.id,tokenHash:row.tokenHash,customers:row.customers as 'all'|string[],...(actors?{requesterActors:actors as Record<string,string>}: {}),...(review?{reviewCustomers:review as string[]}: {}),...(commercial?{commercialCustomers:commercial as string[]}: {}),...(commercialRequests?{commercialRequestCustomers:commercialRequests as string[]}: {}),...(row.commercialCatalog===true?{commercialCatalog:true as const}: {}),...(typeof row.mfaGeneration==='string'?{mfaGeneration:row.mfaGeneration}:{}),...(row.passwordManagement===true?{passwordManagement:true as const}:{})};
 });
}
export function authenticateConsoleOperator(header:string|undefined,operators:VendorConsoleOperator[]):VendorConsoleOperator|null{
 const encoded=header?.match(/^Basic ([A-Za-z0-9+/]+={0,2})$/)?.[1];if(!encoded||encoded.length>256)return null;
 const decoded=Buffer.from(encoded,'base64');if(decoded.toString('base64')!==encoded)return null;
 const match=/^([a-zA-Z0-9_-]{1,63}):([a-f0-9]{64})$/.exec(decoded.toString('utf8'));if(!match)return null;
 const candidate=createHash('sha256').update(match[2]).digest();let found:VendorConsoleOperator|null=null;
 for(const operator of operators){const matches=timingSafeEqual(candidate,Buffer.from(operator.tokenHash,'hex'));if(matches&&operator.id===match[1]&&!operator.passwordVerifier&&!operator.passwordManagement)found=operator;}
 return found;
}
export const canInspectCustomer=(operator:VendorConsoleOperator,id:string)=>operator.customers==='all'||operator.customers.includes(id);
