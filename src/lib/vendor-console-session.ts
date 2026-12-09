import {createHash,randomBytes} from 'node:crypto';
import type {VendorConsoleOperator} from './vendor-console-operators';
const cookieName='__Host-iassetspro_owner';
const absolute=8*60*60*1000,idle=30*60*1000;
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
export function createOwnerSessions(now=Date.now){
 const sessions=new Map<string,{operatorId:string;credentialHash:string;expires:number;lastSeen:number}>();
 const prune=()=>{const t=now();for(const [key,s] of sessions)if(t>=s.expires||t-s.lastSeen>=idle)sessions.delete(key);};
 const read=(header:string|undefined)=>{const values=(header??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(cookieName+'='));return values.length===1&&/^[a-f0-9]{64}$/.test(values[0].slice(cookieName.length+1))?digest(values[0].slice(cookieName.length+1)):null;};
 const cookie=(value:string,maxAge:number)=>`${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
 return {count(operator:VendorConsoleOperator){prune();return [...sessions.values()].filter(s=>s.operatorId===operator.id&&s.credentialHash===operator.tokenHash).length;},revokeAll(operator:VendorConsoleOperator){for(const [key,s] of sessions)if(s.operatorId===operator.id)sessions.delete(key);return cookie('',0);},issue(operator:VendorConsoleOperator,oldCookie?:string){prune();const old=read(oldCookie);if(old)sessions.delete(old);if(sessions.size>=128)throw new Error('Session capacity reached');const secret=randomBytes(32).toString('hex'),t=now();sessions.set(digest(secret),{operatorId:operator.id,credentialHash:operator.tokenHash,expires:t+absolute,lastSeen:t});return cookie(secret,absolute/1000);},get(header:string|undefined,operators:VendorConsoleOperator[]){prune();const key=read(header);const s=key&&sessions.get(key);if(!key||!s)return null;const operator=operators.find(o=>o.id===s.operatorId&&o.tokenHash===s.credentialHash);if(!operator){sessions.delete(key);return null;}s.lastSeen=now();return operator;},revoke(header:string|undefined){const key=read(header);if(key)sessions.delete(key);return cookie('',0);}};
}
