import {request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import type {OriginEvidence,PublicationOperations,PublicationPolicy,PublicationRecord} from './customer-publication';

const API='https://api.cloudflare.com/client/v4';
const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function parseRecord(raw:unknown):PublicationRecord{
 if(!isRecord(raw)||typeof raw.id!=='string'||typeof raw.name!=='string'||typeof raw.type!=='string'||typeof raw.content!=='string'||typeof raw.proxied!=='boolean'||typeof raw.ttl!=='number')throw new Error('Unexpected DNS record response');
 return {id:raw.id,name:raw.name,type:raw.type,content:raw.content,proxied:raw.proxied,ttl:raw.ttl};
}
export function cloudflarePublicationOperations(policy:PublicationPolicy,hostname:string,token:string,fetcher:typeof fetch=fetch,originCheck=verifyOriginHttps):PublicationOperations{
 if(!/^[A-Za-z0-9_-]{20,256}$/.test(token)||!/^[a-f0-9]{32}$/.test(policy.zoneId)||!hostname.endsWith('.'+policy.zoneName))throw new Error('Scoped publication credentials and exact zone required');
 const path='/zones/'+policy.zoneId;
 async function api(suffix:string,method:'GET'|'POST'='GET',body?:unknown){
  const r=await fetcher(API+path+suffix,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw new Error('Cloudflare request refused');
  const data:unknown=await r.json();
  if(!isRecord(data)||data.success!==true||!Object.hasOwn(data,'result'))throw new Error('Cloudflare response unavailable');
  return data;
 }
 return {
  async zone(){const r=(await api('')).result;if(!isRecord(r)||typeof r.id!=='string'||typeof r.name!=='string'||typeof r.status!=='string')throw new Error('Zone evidence unavailable');return {id:r.id,name:r.name,status:r.status};},
  async sslMode(){const r=(await api('/settings/ssl')).result;if(!isRecord(r)||r.id!=='ssl'||typeof r.value!=='string')throw new Error('TLS policy unavailable');return r.value;},
  async records(){
   const r=await api('/dns_records?'+new URLSearchParams({'name.exact':hostname,per_page:'100',page:'1'}).toString());
   const info=r.result_info;
   if(!Array.isArray(r.result)||!isRecord(info)||typeof info.total_count!=='number'||info.total_count!==r.result.length||r.result.length>100)throw new Error('Complete DNS inventory unavailable');
   // Reject every returned record, including non-address records and unexpected names.
   return r.result.map(parseRecord);
  },
  origin:()=>originCheck(policy.originIPv4,hostname),
  async create(body){return parseRecord((await api('/dns_records','POST',body)).result);},
 };
}
/** Direct origin TLS using public trust and exact SNI/Host; no insecure CA or redirects. */
export async function verifyOriginHttps(ip:string,hostname:string):Promise<OriginEvidence>{
 async function read(path:string):Promise<Record<string,unknown>>{
  return new Promise((resolve,reject)=>{
   const req=request({hostname:ip,port:443,servername:hostname,method:'GET',path,headers:{Host:hostname,Accept:'application/json','Cache-Control':'no-cache'},rejectUnauthorized:true,checkServerIdentity:(_name,certificate)=>checkServerIdentity(hostname,certificate),agent:false,timeout:8000},res=>{
    if(res.statusCode!==200){res.resume();reject(new Error('Origin HTTPS request refused'));return;}
    const chunks:Buffer[]=[];let total=0;
    res.on('data',(chunk:Buffer)=>{total+=chunk.length;if(total>65536){req.destroy(new Error('Origin response too large'));return;}chunks.push(chunk);});
    res.on('error',reject);
    res.on('end',()=>{try{const data:unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!isRecord(data))throw new Error('Unexpected origin evidence');resolve(data);}catch{reject(new Error('Origin evidence unavailable'));}});
   });
   const deadline=setTimeout(()=>req.destroy(new Error('Origin deadline exceeded')),10000);
   req.on('close',()=>clearTimeout(deadline));req.on('error',reject);req.end();
  });
 }
 const health=await read('/api/health'),setup=await read('/api/setup/first-admin');
 const checks=isRecord(health.checks)?health.checks:{},db=isRecord(checks.database)?checks.database:{},cache=isRecord(checks.cache)?checks.cache:{},redis=isRecord(checks.redis)?checks.redis:{},data=isRecord(setup.data)?setup.data:{};
 const text=(v:unknown)=>typeof v==='string'?v:'';
 return {installationId:text(health.installationId),buildVersion:text(health.buildVersion),status:text(health.status),database:text(db.status),cache:text(cache.status),redis:text(redis.status),firstAdminClosed:setup.success===true&&data.setupRequired===false,constantsReady:setup.success===true&&data.constantsReady===true};
}
