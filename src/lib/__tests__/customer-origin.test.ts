import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {prepareCustomerInstallation} from '../customer-installation-plan';
import {inspectOriginCertificate,renderCustomerOrigin,reviewCustomerOrigin} from '../customer-origin';
const plan=prepareCustomerInstallation({version:1,customerId:'fixture',hostname:'fixture.example.test',environment:'staging',release:'a'.repeat(40),databasePort:5432,appPort:3101,redisPort:6401,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[5432],reservedPaths:[],serviceNames:[],osAccounts:[]});
let root:string,chain:Buffer,key:Buffer,other:Buffer;
const openssl=(args:string[])=>execFileSync('openssl',args,{stdio:'ignore'});
beforeAll(()=>{
 root=mkdtempSync(join(tmpdir(),'iassetspro-origin-test-'));
 const p=(name:string)=>join(root,name);
 openssl(['req','-x509','-newkey','rsa:2048','-nodes','-days','90','-subj','/CN=Disposable Test CA','-addext','basicConstraints=critical,CA:TRUE','-keyout',p('ca.key'),'-out',p('ca.pem')]);
 openssl(['req','-new','-newkey','rsa:2048','-nodes','-subj','/CN=fixture.example.test','-keyout',p('leaf.key'),'-out',p('leaf.csr')]);
 writeFileSync(p('extensions.cnf'),'basicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:fixture.example.test\nextendedKeyUsage=serverAuth\n');
 openssl(['x509','-req','-in',p('leaf.csr'),'-CA',p('ca.pem'),'-CAkey',p('ca.key'),'-CAcreateserial','-days','60','-extfile',p('extensions.cnf'),'-out',p('leaf.pem')]);
 chain=Buffer.concat([readFileSync(p('leaf.pem')),readFileSync(p('ca.pem'))]);key=readFileSync(p('leaf.key'));other=readFileSync(p('ca.key'));
},30000);
afterAll(()=>{if(root)rmSync(root,{recursive:true,force:true});});
describe('customer origin template and supplied certificate checks',()=>{
 it('generates exact hostname and fixed loopback upstream with trusted forwarding headers',()=>{const t=renderCustomerOrigin(plan);expect(t.config).toContain('server_name fixture.example.test;');expect(t.config).toContain('return 308 https://fixture.example.test$request_uri;');expect(t.config).toContain('ssl_protocols TLSv1.2 TLSv1.3;');expect(t.config).toContain('limit_except GET { deny all; }');expect(t.config).not.toContain('default_server');expect(t.proxy).toContain('proxy_pass http://127.0.0.1:3101;');expect(t.proxy).toContain('proxy_set_header Host fixture.example.test;');expect(t.proxy).toContain('proxy_set_header X-Forwarded-For $remote_addr;');expect(t.proxy).not.toContain('$http_host');expect(t.proxy).not.toContain('$proxy_add_x_forwarded_for');expect(t.keyPath).toBe('/etc/iassetspro-customers/fixture/origin-tls/privkey.pem');});
 it('checks actual leaf hostname, matching private key, chain order and remaining validity',()=>{const r=inspectOriginCertificate(plan.allocation.hostname,chain,key);expect(r.chainSha256).toMatch(/^[a-f0-9]{64}$/);expect(r.publicKeySha256).toMatch(/^[a-f0-9]{64}$/);expect(JSON.stringify(r)).not.toContain('PRIVATE KEY');expect(()=>inspectOriginCertificate('other.example.test',chain,key)).toThrow(/mismatch/);expect(()=>inspectOriginCertificate(plan.allocation.hostname,chain,other)).toThrow(/mismatch/);expect(()=>inspectOriginCertificate(plan.allocation.hostname,chain,key,new Date(Date.now()+50*86400000))).toThrow(/validity/);expect(()=>inspectOriginCertificate(plan.allocation.hostname,Buffer.concat([chain,Buffer.from('unexpected')]),key)).toThrow(/PEM/);});
 it('rejects CA as leaf and binds exact startup and certificate/template evidence',()=>{expect(()=>inspectOriginCertificate(plan.allocation.hostname,readFileSync(join(root,'ca.pem')),other)).toThrow();const cert=inspectOriginCertificate(plan.allocation.hostname,chain,key),r=reviewCustomerOrigin(plan,'b'.repeat(64),cert);expect(r.originDigest).toMatch(/^[a-f0-9]{64}$/);expect(reviewCustomerOrigin(plan,'c'.repeat(64),cert).originDigest).not.toBe(r.originDigest);expect(reviewCustomerOrigin(plan,'b'.repeat(64),{...cert,chainSha256:'d'.repeat(64)}).originDigest).not.toBe(r.originDigest);expect(()=>reviewCustomerOrigin(plan,'wrong',cert)).toThrow();});
});

// Opt-in local syntax rehearsal only. Never loads the host nginx configuration or starts a listener.
it.skipIf(process.env.IASSETSPRO_NGINX_SYNTAX_FIXTURE!=='1')('checks rendered syntax in a disposable nginx configuration',()=>{
 const t=renderCustomerOrigin(plan),path=(name:string)=>join(root,name);
 writeFileSync(path('fullchain.pem'),chain);writeFileSync(path('privkey.pem'),key,{mode:0o600});
 writeFileSync(path('proxy.inc'),t.proxy);
 writeFileSync(path('vhost.conf'),t.config.replaceAll(t.certificatePath,path('fullchain.pem')).replaceAll(t.keyPath,path('privkey.pem')).replaceAll(t.includePath,path('proxy.inc')).replace('listen 80;','listen 127.0.0.1:18080;').replace('listen 443 ssl;','listen 127.0.0.1:18443 ssl;'));
 writeFileSync(path('nginx.conf'),'error_log stderr;\npid '+path('nginx.pid')+';\nevents {}\nhttp { access_log off; client_body_temp_path '+path('body')+'; proxy_temp_path '+path('proxy-temp')+'; fastcgi_temp_path '+path('fastcgi')+'; uwsgi_temp_path '+path('uwsgi')+'; scgi_temp_path '+path('scgi')+'; include '+path('vhost.conf')+'; }\n');
 execFileSync('/usr/sbin/nginx',['-t','-p',root+'/', '-c',path('nginx.conf')],{stdio:'pipe',timeout:10000});
});
