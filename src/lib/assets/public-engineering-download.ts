import {request} from 'node:https';
import {Resolver} from 'node:dns/promises';
import {isIPv4} from 'node:net';
import {safeSourceUrl,validateSourceFilename,validateSourceBytes,MAX_SOURCE_BYTES} from './engineering-source-discovery';

/** Only exact operator-approved public HTTPS hosts; do not follow redirects,
 * forward browser cookies, or accept arbitrary credential-bearing URLs. */
const defaultHosts=['www.skf.com','skf.com','cdn.skfmediahub.skf.com','www.siemens.com','support.industry.siemens.com','cache.industry.siemens.com','library.e.abb.com','new.abb.com','www.festo.com','www.nsk.com','www.traceparts.com','www.sew-eurodrive.com','www.monforts.de','www.brueckner-textile.com'];
export function validatePublicSourceDownload(raw:unknown,additionalHosts=process.env.IASSETSPRO_ENGINEERING_DOWNLOAD_HOSTS||''){
 const url=safeSourceUrl(raw);
 if(!url||url.search)throw Error('Use a direct public HTTPS file URL without access tokens or query parameters');
 const allowed=new Set([...defaultHosts,...additionalHosts.split(',').map(x=>x.trim().toLowerCase()).filter(x=>/^[a-z0-9.-]+$/.test(x))]);
 if(!allowed.has(url.hostname))throw Error('This supplier host is not enabled for server downloads. Open its official portal, obtain authorization and upload the original file.');
 let basename:string;
 try{basename=decodeURIComponent(url.pathname.split('/').at(-1)||'');}catch{throw Error('Invalid source filename');}
 return {url,...validateSourceFilename(basename)};
}
export function publicIPv4(address:string){
 if(!isIPv4(address))return false;
 const [a,b,c]=address.split('.').map(Number);
 return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||
  a===192&&(b===168||b===0||b===88&&c===99)||a===100&&b>=64&&b<=127||
  a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
export async function downloadPublicEngineeringSource(raw:unknown){
 const {url,filename,format}=validatePublicSourceDownload(raw);
 const resolver=new Resolver({timeout:3000,tries:1});
 const addresses=await resolver.resolve4(url.hostname);
 if(!addresses.length||addresses.some(ip=>!publicIPv4(ip)))throw Error('Supplier DNS did not resolve to a verified public address');
 // Connect to the validated address directly, retaining the original TLS
 // hostname and Host header. This closes DNS rebinding between lookup/fetch.
 const bytes=await new Promise<Buffer>((resolve,reject)=>{
  let timer:ReturnType<typeof setTimeout>;
  const req=request({protocol:'https:',hostname:addresses[0],port:443,servername:url.hostname,
    method:'GET',path:url.pathname,headers:{Host:url.hostname,Accept:'application/octet-stream, application/pdf, model/gltf-binary, image/png, image/jpeg, image/webp','Accept-Encoding':'identity','User-Agent':'iAssetsPro-Engineering-Source/1.0'},agent:false,rejectUnauthorized:true},
    res=>{
     const length=Number(res.headers['content-length']||0);
     if(res.statusCode!==200||length>MAX_SOURCE_BYTES||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){
      res.destroy();reject(Error('Supplier did not return an eligible public file; use the authorized supplier portal'));return;
     }
     const chunks:Buffer[]=[];let total=0;
     res.on('data',(chunk:Buffer)=>{total+=chunk.length;if(total>MAX_SOURCE_BYTES){res.destroy(Error('Source exceeds 25 MB'));return;}chunks.push(chunk);});
     res.on('end',()=>{clearTimeout(timer);resolve(Buffer.concat(chunks,total));});
     res.on('error',reject);
     res.on('aborted',()=>reject(Error('Supplier interrupted file delivery')));
    });
  timer=setTimeout(()=>req.destroy(Error('Supplier download timed out')),20000);
  req.on('error',reject);req.on('close',()=>clearTimeout(timer));req.end();
 });
 validateSourceBytes(bytes,format);
 return {bytes,filename,format,url:url.href};
}
