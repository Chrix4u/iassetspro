/** Request-bound, single-use proof for the private console only.
 * This is not licensing authorization and must use a different Ed25519 key.
 */
import {randomBytes,sign,verify,type KeyObject} from 'node:crypto';
const audience='iassetspro-vendor-console-v1';
const lifetime=10000,limit=2048;
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,63}$/.test(v);
const validTarget=(v:unknown):v is string=>typeof v==='string'&&v.length<=2048&&/^\/[!-~]*$/.test(v)&&!v.startsWith('//')&&!v.includes('\\')&&!v.includes('#');
const validMethod=(v:unknown):v is string=>v==='GET'||v==='POST';
type Session={ownerId:string;binding:string;credentialRevision:string;policyRevision:string;authentication:'login';expiresAt:string};
const bytes=(s:string)=>Buffer.from(audience+'\n'+s,'utf8');
export function issueOwnerGatewayProof(key:KeyObject,session:Session,method:string,target:string,now=Date.now()):string{
 if(key.type!=='private'||key.asymmetricKeyType!=='ed25519'||!id(session.ownerId)||!hex(session.binding)||!hex(session.credentialRevision)||!hex(session.policyRevision)||session.authentication!=='login'||!validMethod(method)||!validTarget(target)||!Number.isSafeInteger(now))throw new Error('Invalid gateway proof context');
 const expiresAt=Math.min(now+lifetime,Date.parse(session.expiresAt));
 if(!Number.isSafeInteger(expiresAt)||expiresAt<=now)throw new Error('Identity session ended');
 const payload={version:1,audience,ownerId:session.ownerId,binding:session.binding,credentialRevision:session.credentialRevision,policyRevision:session.policyRevision,method,target,issuedAt:now,expiresAt,nonce:randomBytes(32).toString('hex')};
 const encoded=Buffer.from(JSON.stringify(payload),'utf8').toString('base64url');
 return encoded+'.'+sign(null,bytes(encoded),key).toString('base64url');
}
export function createOwnerGatewayProofVerifier(key:KeyObject,clock=Date.now){
 if(key.type!=='public'||key.asymmetricKeyType!=='ed25519')throw new Error('Pinned gateway public key required');
 const used=new Map<string,number>();
 return (proof:unknown,method:string,target:string):string|null=>{
  try{
   const now=clock();
   if(!Number.isSafeInteger(now)||!validMethod(method)||!validTarget(target)||typeof proof!=='string'||proof.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(proof))return null;
   const [encoded,signature]=proof.split('.');
   const sig=Buffer.from(signature,'base64url'),raw=Buffer.from(encoded,'base64url');
   if(sig.length!==64||sig.toString('base64url')!==signature||raw.toString('base64url')!==encoded||!verify(null,bytes(encoded),key,sig))return null;
   const p=JSON.parse(raw.toString('utf8'));
   if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==11||p.version!==1||p.audience!==audience||!id(p.ownerId)||!hex(p.binding)||!hex(p.credentialRevision)||!hex(p.policyRevision)||p.method!==method||p.target!==target||!Number.isSafeInteger(p.issuedAt)||!Number.isSafeInteger(p.expiresAt)||p.issuedAt>now||p.expiresAt<=now||p.expiresAt<=p.issuedAt||p.expiresAt-p.issuedAt>lifetime||!hex(p.nonce))return null;
   for(const [nonce,expiry] of used)if(expiry<=now)used.delete(nonce);
   if(used.has(p.nonce)||used.size>=limit)return null;
   used.set(p.nonce,p.expiresAt);
   return p.ownerId;
  }catch{return null;}
 };
}
