/** Private console transport. Browser cookies, authorization headers and
 * browser-supplied identity claims are never forwarded. The gateway owns auth.
 */
import {createHash} from 'node:crypto';
import {draftEnhancement,customerSearchEnhancement,renewalNotificationEnhancement} from './vendor-console-views';
const scripts=[draftEnhancement,customerSearchEnhancement,renewalNotificationEnhancement].map(s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'").join(' ');
import {request,type IncomingMessage,type ServerResponse} from 'node:http';
const host='iassetsproadmin.lightworldtech.com';
const responseHeaders=['content-type','content-disposition','location','cache-control','content-security-policy','referrer-policy','x-content-type-options','x-frame-options','allow','retry-after'] as const;
export function createOwnerGatewayConsoleForwarder(config:{port:number;proxyToken:string}){
 if(!Number.isInteger(config.port)||config.port<1024||config.port>65535||! /^[a-f0-9]{64}$/.test(config.proxyToken))throw new Error('Reviewed console transport required');
 return async(req:IncomingMessage,res:ServerResponse,proof:string)=>{
  const path=req.url??'',method=req.method??'';
  if(!/^\/[!-~]*$/.test(path)||path.startsWith('//')||path.includes('\\')||path.includes('#')||path.length>2048||!['GET','POST'].includes(method))throw new Error('Invalid console request');
  const headers:Record<string,string>={host,'x-iassetspro-console-proxy':config.proxyToken,'x-iassetspro-owner-proof':proof};
  const chunks:Buffer[]=[];let size=0;
  if(method==='POST'){
   if(req.headers.origin!=='https://'+host||req.headers['content-type']!=='application/x-www-form-urlencoded')throw new Error('Same-origin form required');
   for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>262144)throw new Error('Console form too large');chunks.push(b);}
   const form=new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
   if([...form.keys()].some(k=>/password|factor|totp|^otp$|secret|recovery|challengeId|reviewFingerprint/i.test(k)))throw Error('Protected input cannot be forwarded');
   headers.origin='https://'+host;headers['content-type']='application/x-www-form-urlencoded';headers['content-length']=String(size);
  }else if(req.headers['content-length']||req.headers['transfer-encoding'])throw new Error('GET body refused');
  await new Promise<void>((resolve,reject)=>{
   const upstream=request({hostname:'127.0.0.1',port:config.port,path,method,headers,agent:false,timeout:15000},r=>{
    const location=r.headers.location;
    if(location&&(!location.startsWith('/')||location.startsWith('//')||location.includes('\\')||/[\x00-\x20]/.test(location))){r.resume();reject(new Error('External console redirect refused'));return;}
    res.statusCode=r.statusCode??502;
    for(const h of responseHeaders){const value=r.headers[h];if(typeof value==='string')res.setHeader(h,value);}
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src "+scripts+"; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
    r.on('error',reject);r.on('end',resolve);r.pipe(res);
   });
   upstream.on('error',reject);upstream.on('timeout',()=>upstream.destroy(new Error('Console timeout')));
   res.on('close',()=>{if(!res.writableEnded)upstream.destroy();});
   upstream.end(method==='POST'?Buffer.concat(chunks):undefined);
  });
 };
}
