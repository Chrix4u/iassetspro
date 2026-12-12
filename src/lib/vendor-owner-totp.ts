/** RFC 6238 TOTP primitives for future owner MFA. Not an authentication endpoint.
 * A caller must atomically persist the accepted counter before issuing a session.
 */
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
const ALPHABET='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS=30_000;
function encodeBase32(bytes:Buffer):string{
 let bits=0,buffer=0,out='';
 for(const byte of bytes){buffer=(buffer<<8)|byte;bits+=8;while(bits>=5){bits-=5;out+=ALPHABET[(buffer>>>bits)&31];}}
 if(bits)out+=ALPHABET[(buffer<<(5-bits))&31];
 return out;
}
function decodeSecret(secret:unknown):Buffer{
 // Exactly 160 bits, canonical unpadded uppercase Base32.
 if(typeof secret!=='string'||! /^[A-Z2-7]{32}$/.test(secret))throw new Error('Invalid authenticator configuration');
 let bits=0,buffer=0;const bytes:number[]=[];
 for(const char of secret){buffer=(buffer<<5)|ALPHABET.indexOf(char);bits+=5;if(bits>=8){bits-=8;bytes.push((buffer>>>bits)&255);}}
 return Buffer.from(bytes);
}
export function generateOwnerTotpSecret():string{return encodeBase32(randomBytes(20));}
function codeAt(key:Buffer,counter:number):string{
 const bytes=Buffer.alloc(8);bytes.writeBigUInt64BE(BigInt(counter));
 const digest=createHmac('sha1',key).update(bytes).digest(),offset=digest[digest.length-1]&15;
 return String((digest.readUInt32BE(offset)&0x7fffffff)%1_000_000).padStart(6,'0');
}
/** Verification is side-effect-free; replay prevention requires durable atomic compare-and-set by caller. */
export function matchOwnerTotp(secret:unknown,code:unknown,nowMs:number,lastAcceptedCounter:number|null):number|null{
 const key=decodeSecret(secret);
 if(!Number.isSafeInteger(nowMs)||nowMs<0||lastAcceptedCounter!==null&&(!Number.isSafeInteger(lastAcceptedCounter)||lastAcceptedCounter<0))throw new Error('Invalid authenticator state');
 if(typeof code!=='string'||! /^[0-9]{6}$/.test(code))return null;
 const current=Math.floor(nowMs/STEP_MS),candidate=Buffer.from(code,'ascii');
 let match:number|null=null;
 for(const counter of [current-1,current,current+1]){
  if(counter<0)continue;
  const equal=timingSafeEqual(candidate,Buffer.from(codeAt(key,counter),'ascii'));
  if(equal&&(lastAcceptedCounter===null||counter>lastAcceptedCounter))match=counter;
 }
 return match;
}
/** Fail closed if the durable counter cannot be claimed, including concurrent replay. */
export async function verifyOwnerTotpOnce(secret:unknown,code:unknown,nowMs:number,lastAcceptedCounter:number|null,claim:(expected:number|null,next:number)=>Promise<boolean>):Promise<boolean>{
 const next=matchOwnerTotp(secret,code,nowMs,lastAcceptedCounter);
 if(next===null)return false;
 return (await claim(lastAcceptedCounter,next))===true;
}
