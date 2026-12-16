/** Owner identity authority. This module runs only inside the trusted identity
 * service. The console must never instantiate it or receive its session secret,
 * password verifier, MFA material or authority credentials.
 */
import {createHash,randomBytes} from 'node:crypto';
import {brokerCredentialRevision} from './vendor-owner-broker';
import {verifyOwnerPassword} from './vendor-owner-password-store';
import type {OwnerAuthorizationPolicy} from './vendor-owner-authorization';
import type {VendorConsoleOperator} from './vendor-console-operators';
import type {OwnerMfaStore} from './vendor-owner-mfa-store';
type IdentitySession={ownerId:string;binding:string;credentialRevision:string;policyRevision:string;authentication:'login';expiresAt:string};
type Dependencies={operator:()=>VendorConsoleOperator;policy:()=>OwnerAuthorizationPolicy;mfa:Pick<OwnerMfaStore,'status'|'verify'>;now?:()=>Date};
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const lifetime=600000;
export function createOwnerIdentityAuthority(deps:Dependencies){
 const now=deps.now??(()=>new Date());
 const sessions=new Map<string,IdentitySession>();
 let window=-1,attempts=0;
 const current=()=>{
  const operator=deps.operator(),policy=deps.policy(),revision=brokerCredentialRevision(operator);
  if(operator.id!==policy.ownerId||policy.credentialRevision!==revision||!hex(policy.revision)||deps.mfa.status(operator.id,operator.mfaGeneration!).status!=='active')throw new Error('Current enrolled identity required');
  return {operator,policy,revision};
 };
 const key=(secret:unknown)=>hex(secret)?hash(secret):null;
 const revoke=(secret:unknown)=>{const k=key(secret);if(k)sessions.delete(k);};
 const get=(secret:unknown):IdentitySession|null=>{
  const k=key(secret),s=k?sessions.get(k):undefined;
  if(!k||!s)return null;
  try{
   const c=current();
   if(Date.parse(s.expiresAt)<=now().getTime()||s.ownerId!==c.operator.id||s.credentialRevision!==c.revision||s.policyRevision!==c.policy.revision)throw new Error('Session invalid');
   return {...s};
  }catch{sessions.delete(k);return null;}
 };
 return {
  signIn(input:{username:string;password:string;factor:string}):string|null{
   const t=now(),slot=Math.floor(t.getTime()/60000);
   if(window!==slot){window=slot;attempts=0;}
   if(++attempts>5)return null;
   try{
    const c=current();
    if(input.username!==c.operator.id||!/^\d{6}$/.test(input.factor)||!verifyOwnerPassword(c.operator,input.password,8)||!deps.mfa.verify(c.operator.id,c.operator.mfaGeneration!,'login',input.factor,t.getTime()))return null;
    const verified=current();
    if(verified.operator.id!==c.operator.id||verified.revision!==c.revision||verified.policy.revision!==c.policy.revision)return null;
    const secret=randomBytes(32).toString('hex');
    const s:IdentitySession={ownerId:c.operator.id,binding:hash('iassetspro-broker-session-v1\n'+secret),credentialRevision:c.revision,policyRevision:c.policy.revision,authentication:'login',expiresAt:new Date(t.getTime()+lifetime).toISOString()};
    // One active owner session. Replacement invalidates all previous challenges.
    sessions.clear();sessions.set(hash(secret),s);
    return secret;
   }catch{return null;}
  },
  get,revoke,
  revokeAll(){sessions.clear();}
 };
}
