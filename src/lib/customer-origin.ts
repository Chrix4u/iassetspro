import {createHash,createPrivateKey,createPublicKey,X509Certificate} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';

const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
/** Inspect supplied certificate material. Trust-chain verification is a separate required operator check. */
export function inspectOriginCertificate(hostname:string,chain:Buffer,key:Buffer,now=new Date()){
 if(chain.length>65536||key.length>32768||!Number.isFinite(now.getTime()))throw new Error('Invalid certificate material');
 const pem=chain.toString('utf8'),blocks=pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)??[];
 if(!blocks.length||blocks.length>8||pem.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,'').trim())throw new Error('Exact PEM certificate chain required');
 const certs=blocks.map(b=>new X509Certificate(b)),leaf=certs[0];
 if(leaf.ca||!leaf.checkHost(hostname,{subject:'never'})||!leaf.checkPrivateKey(createPrivateKey(key)))throw new Error('Certificate hostname or private key mismatch');
 for(const cert of certs)if(Date.parse(cert.validFrom)>now.getTime()||Date.parse(cert.validTo)<now.getTime()+14*86400000)throw new Error('Certificate chain requires at least 14 days remaining validity');
 for(let i=1;i<certs.length;i++)if(!certs[i].ca||!certs[i-1].checkIssued(certs[i])||!certs[i-1].verify(certs[i].publicKey))throw new Error('Certificate chain order or signature mismatch');
 return {chainSha256:sha(chain),leafFingerprint:leaf.fingerprint256,publicKeySha256:sha(createPublicKey(createPrivateKey(key)).export({type:'spki',format:'der'})),expiresAt:new Date(leaf.validTo).toISOString()};
}
export function renderCustomerOrigin(plan:CustomerInstallationPlan){
 const a=plan.allocation,h=a.hostname,root=a.storage.configRoot+'/origin-tls';
 // Never use request-supplied host or upstream values in proxy targets.
 const config=[
 '# iAssetsPro new customer origin; reviewed before inclusion in nginx http context.',
 'server {','    listen 80;','    server_name '+h+';',
 '    return 308 https://'+h+'$request_uri;','}',
 'server {','    listen 443 ssl;','    server_name '+h+';',
 '    ssl_certificate '+root+'/fullchain.pem;','    ssl_certificate_key '+root+'/privkey.pem;',
 '    ssl_protocols TLSv1.2 TLSv1.3;','    ssl_session_tickets off;',
 '    client_max_body_size 100m;',
 '    location = /api/setup/first-admin {','        limit_except GET { deny all; }','        include '+root+'/proxy.inc;','    }',
 '    location / {','        include '+root+'/proxy.inc;','    }','}','',
 ].join('\n');
 const proxy=[
 'proxy_pass http://127.0.0.1:'+a.app.port+';',
 'proxy_http_version 1.1;',
 'proxy_set_header Host '+h+';',
 'proxy_set_header X-Forwarded-Host '+h+';',
 'proxy_set_header X-Forwarded-Proto https;',
 'proxy_set_header X-Forwarded-Port 443;',
 'proxy_set_header X-Real-IP $remote_addr;',
 'proxy_set_header X-Forwarded-For $remote_addr;',
 'proxy_set_header Forwarded "";',
 'proxy_set_header Connection "";',
 'proxy_connect_timeout 5s;',
 'proxy_read_timeout 120s;',
 'proxy_send_timeout 120s;',
 'proxy_cache off;',
 '','',
 ].join('\n');
 return {config,proxy,certificatePath:root+'/fullchain.pem',keyPath:root+'/privkey.pem',includePath:root+'/proxy.inc',vhostName:'iassetspro-customer-'+a.customerId+'.conf'};
}
export function reviewCustomerOrigin(plan:CustomerInstallationPlan,startupDigest:string,certificate:ReturnType<typeof inspectOriginCertificate>){
 if(!/^[a-f0-9]{64}$/.test(startupDigest))throw new Error('Reviewed startup required');
 const template=renderCustomerOrigin(plan);
 const body={version:1,planDigest:plan.digest,startupDigest,hostname:plan.allocation.hostname,customerId:plan.allocation.customerId,release:plan.allocation.release,certificate,templateSha256:sha(template.config),proxySha256:sha(template.proxy),certificatePath:template.certificatePath,keyPath:template.keyPath,includePath:template.includePath,vhostName:template.vhostName};
 return {...body,originDigest:sha(JSON.stringify(body))};
}
