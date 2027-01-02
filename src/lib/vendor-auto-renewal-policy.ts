/** Independently preapproved sandbox payment/renewal policy. No signing keys,
 * provider credentials or authority to write entitlements belong here. */
import {createHash,verify,type KeyObject} from 'node:crypto';
import {isControlPlaneCoreModule} from './module-access';

const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const iso=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const money=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=1e12;
const moduleCode=(x:unknown):x is string=>typeof x==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(x)&&!isControlPlaneCoreModule(x);
const month=(x:unknown):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=1&&x<=12;
const currency=(x:unknown):x is string=>['GHS','USD','EUR','GBP'].includes(x as string);
type Policy={version:1;revision:string;environment:'test';provider:'paystack';customerId:string;companyId:string;actorId:string;currency:string;maxAmountMinor:number;allowedModules:string[];allowedMonths:number[];issuedAt:string;expiresAt:string};
type Authority={id:string;key:KeyObject};
type Authorities={requester:Authority;approver:Authority};
export type AutoRenewalContext={customerId:string;companyId:string;actorId:string;environment:string;provider:string;currency:string;amountMinor:number;modules:string[];months:number;policyRevision:string};
const fields=['version','revision','environment','provider','customerId','companyId','actorId','currency','maxAmountMinor','allowedModules','allowedMonths','issuedAt','expiresAt'];
function parse(raw:unknown):Policy{
 if(!obj(raw)||Object.keys(raw).length!==fields.length||!fields.every(k=>Object.hasOwn(raw,k))||
 raw.version!==1||!id(raw.revision)||raw.environment!=='test'||raw.provider!=='paystack'||!id(raw.customerId)||!id(raw.companyId)||!id(raw.actorId)||
 !currency(raw.currency)||!money(raw.maxAmountMinor)||!Array.isArray(raw.allowedModules)||!raw.allowedModules.length||raw.allowedModules.length>100||!raw.allowedModules.every(moduleCode)||new Set(raw.allowedModules).size!==raw.allowedModules.length||
 !Array.isArray(raw.allowedMonths)||!raw.allowedMonths.length||raw.allowedMonths.length>12||!raw.allowedMonths.every(month)||new Set(raw.allowedMonths).size!==raw.allowedMonths.length||
 !iso(raw.issuedAt)||!iso(raw.expiresAt)||raw.issuedAt>=raw.expiresAt||Date.parse(raw.expiresAt)-Date.parse(raw.issuedAt)>90*86400000)throw Error('Bounded sandbox renewal policy required');
 return {version:1,revision:raw.revision,environment:'test',provider:'paystack',customerId:raw.customerId,companyId:raw.companyId,actorId:raw.actorId,currency:raw.currency,maxAmountMinor:raw.maxAmountMinor,allowedModules:[...raw.allowedModules].sort(),allowedMonths:[...raw.allowedMonths].sort((a,b)=>a-b),issuedAt:raw.issuedAt,expiresAt:raw.expiresAt};
}
export function autoRenewalPolicySigningBytes(raw:unknown){return Buffer.from('iassetspro-auto-renewal-policy-v1\n'+JSON.stringify(parse(raw)));}
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
export function verifyAutoRenewalPolicy(raw:unknown,authorities:Authorities,context:AutoRenewalContext,now=new Date()){
 if(!obj(raw)||Object.keys(raw).sort().join(',')!=='policy,signatures'||!Array.isArray(raw.signatures)||raw.signatures.length!==2)throw Error('Independent auto-renewal authority required');
 const {requester,approver}=authorities;
 if(!id(requester.id)||!id(approver.id)||requester.id===approver.id||requester.key.asymmetricKeyType!=='ed25519'||approver.key.asymmetricKeyType!=='ed25519'||hash(requester.key.export({format:'der',type:'spki'}))===hash(approver.key.export({format:'der',type:'spki'})))throw Error('Distinct independent authority keys required');
 const p=parse(raw.policy),bytes=autoRenewalPolicySigningBytes(p),seen=new Set<string>();
 for(const s of raw.signatures){
  if(!obj(s)||Object.keys(s).sort().join(',')!=='id,signature'||!id(s.id)||seen.has(s.id)||typeof s.signature!=='string'||! /^[A-Za-z0-9+/]{86}==$/.test(s.signature))throw Error('Invalid policy signature');
  const a=[requester,approver].find(x=>x.id===s.id);
  if(!a||!verify(null,bytes,a.key,Buffer.from(s.signature,'base64')))throw Error('Independent policy signature mismatch');
  seen.add(a.id);
 }
 if(!Number.isFinite(now.getTime())||now.toISOString()<p.issuedAt||now.toISOString()>=p.expiresAt||
 p.revision!==context.policyRevision||p.customerId!==context.customerId||p.companyId!==context.companyId||p.actorId!==context.actorId||
 p.environment!==context.environment||p.provider!==context.provider||p.currency!==context.currency||!money(context.amountMinor)||context.amountMinor>p.maxAmountMinor||
 !Array.isArray(context.modules)||!context.modules.length||new Set(context.modules).size!==context.modules.length||context.modules.some(x=>!p.allowedModules.includes(x))||
 !p.allowedMonths.includes(context.months))throw Error('Automatic renewal outside approved policy');
 return {...p,policyFingerprint:hash(bytes),operators:[...seen].sort()};
}
