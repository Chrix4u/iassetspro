import {connect,checkServerIdentity} from 'node:tls';

export const IASSETSPRO_PUBLIC_HOSTS=['iassetspro.lightworldtech.com','iassetsproadmin.lightworldtech.com','gtp.lightworldtech.com'] as const;
type Host=typeof IASSETSPRO_PUBLIC_HOSTS[number];
type Observation={hostname:string;validFrom:string;validUntil:string;fingerprint256:string};
const day=86400000;
const date=(value:string)=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
export async function probePublicCertificate(host:Host):Promise<Observation>{
 return probePublicCertificateAtAddress(host,host);
}
/** The caller controls the transport address; certificate identity always uses the approved hostname. */
export async function probePublicCertificateAtAddress(host:Host,address:string):Promise<Observation>{
 if(!IASSETSPRO_PUBLIC_HOSTS.includes(host))throw new Error('Unexpected public endpoint');
 return new Promise((resolve,reject)=>{
  let finished=false;
  const socket=connect({host:address,port:443,servername:host,rejectUnauthorized:true,checkServerIdentity:(_name,cert)=>checkServerIdentity(host,cert),minVersion:'TLSv1.2'});
  const finish=(error?:Error,result?:Observation)=>{if(finished)return;finished=true;clearTimeout(timer);socket.destroy();if(error)reject(error);else resolve(result!);};
  const timer=setTimeout(()=>finish(new Error('TLS observation deadline exceeded')),8000);
  socket.on('error',()=>finish(new Error('Trusted TLS connection unavailable')));
  socket.on('close',()=>finish(new Error('TLS connection closed before observation')));
  socket.once('secureConnect',()=>{
   try{
    if(!socket.authorized)throw new Error('Untrusted connection');
    const leaf=socket.getPeerX509Certificate();
    if(!leaf||!leaf.checkHost(host,{subject:'never'}))throw new Error('Public hostname mismatch');
    finish(undefined,{hostname:host,validFrom:new Date(leaf.validFrom).toISOString(),validUntil:new Date(leaf.validTo).toISOString(),fingerprint256:leaf.fingerprint256});
   }catch{finish(new Error('Public certificate evidence unavailable'));}
  });
 });
}
export function classifyPublicCertificate(host:Host,evidence:Observation,now:Date){
 if(evidence.hostname!==host||!date(evidence.validFrom)||!date(evidence.validUntil)||!/^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(evidence.fingerprint256)||!Number.isFinite(now.getTime())||evidence.validFrom>=evidence.validUntil)throw new Error('Invalid certificate observation');
 const remaining=(Date.parse(evidence.validUntil)-now.getTime())/day;
 const status=Date.parse(evidence.validFrom)>now.getTime()||remaining<=0?'invalid':remaining<=7?'critical':remaining<=30?'renewal_due':'healthy';
 return {hostname:host,status,validFrom:evidence.validFrom,validUntil:evidence.validUntil,remainingDays:Math.floor(remaining),fingerprint256:evidence.fingerprint256};
}
export async function inspectPublicCertificates(probe=probePublicCertificate,now=new Date()){
 if(!Number.isFinite(now.getTime()))throw new Error('Valid observation time required');
 const targets=await Promise.all(IASSETSPRO_PUBLIC_HOSTS.map(async host=>{
  try{return classifyPublicCertificate(host,await probe(host),now);}catch{return {hostname:host,status:'unavailable' as const};}
 }));
 return {version:1,observedAt:now.toISOString(),scope:'public_tls_leaf_only' as const,status:targets.every(t=>t.status==='healthy')?'healthy':'attention_required',originCertificateVerified:false,renewalPerformed:false,targets};
}
