import {createHash} from 'node:crypto';
import {parseBootstrapTarget,verifyBootstrapConnection} from './customer-database-bootstrap';

const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const slug=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,29}$/.test(v)&&!v.endsWith('-');
const host=(v:unknown):v is string=>typeof v==='string'&&v.length<=253&&v.includes('.')&&v.split('.').every(s=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s));
const listenPort=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=65535;
const port=(v:unknown):v is number=>listenPort(v)&&v>=1024;
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const name=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
const path=(v:unknown):v is string=>typeof v==='string'&&v.length<=512&&/^\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+$/.test(v)&&!v.split('/').some(p=>p==='.'||p==='..');
const intersects=(a:string,b:string)=>a===b||a.startsWith(b+'/')||b.startsWith(a+'/');
const standalone=['repairs','maintenance_requests','work_orders'] as const;

/** This is a reservation proposal, not proof of host availability or a live installation. */
export function prepareCustomerInstallation(raw:unknown,inventory:unknown){
 if(!object(raw)||!exact(raw,['version','customerId','hostname','environment','release','databasePort','appPort','redisPort','contractReference'])||raw.version!==1||!slug(raw.customerId)||!host(raw.hostname)||!(raw.environment==='production'||raw.environment==='staging')||!sha(raw.release)||!port(raw.databasePort)||!port(raw.appPort)||!port(raw.redisPort)||typeof raw.contractReference!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(raw.contractReference))throw new Error('Invalid customer installation request');
 if(new Set([raw.databasePort,raw.appPort,raw.redisPort]).size!==3)throw new Error('Application, PostgreSQL and dedicated Redis ports must differ');
 if(!object(inventory)||!exact(inventory,['version','approvedZone','hostnames','databaseNames','roleNames','listenPorts','reservedPaths','serviceNames','osAccounts'])||inventory.version!==1||!host(inventory.approvedZone))throw new Error('Reviewed allocation inventory required');
 const list=<T>(key:string,check:(v:unknown)=>v is T):T[]=>{const v=inventory[key];if(!Array.isArray(v)||v.length>20000||!v.every(check)||new Set(v).size!==v.length)throw new Error('Invalid allocation inventory: '+key);return v;};
 const hostnames=list('hostnames',host),databaseNames=list('databaseNames',name),roleNames=list('roleNames',name),ports=list('listenPorts',listenPort),paths=list('reservedPaths',path),services=list('serviceNames',(v):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_.@-]{1,128}$/.test(v));
 if(!raw.hostname.endsWith('.'+inventory.approvedZone)||raw.hostname===inventory.approvedZone)throw new Error('Hostname outside approved zone');
 const accounts=list('osAccounts',(v):v is string=>typeof v==='string'&&/^[a-z_][a-z0-9_-]{0,31}$/.test(v));
 const id=raw.customerId,dbName='iassetspro_customer_'+id.replace(/-/g,'_');
 const target=parseBootstrapTarget({database:dbName,owner:dbName,host:'127.0.0.1',port:raw.databasePort,release:raw.release});
 const runtimeRoot='/opt/iassetspro-customers/'+id,dataRoot='/var/lib/iassetspro-customers/'+id,configRoot='/etc/iassetspro-customers/'+id;
 const suffix=createHash('sha256').update(id).digest('hex').slice(0,20),appUser='iaa-'+suffix,redisUser='iar-'+suffix;
 const service='iassetspro-customer-'+id+'.service',cacheService='iassetspro-customer-'+id+'-redis.service';
 if(accounts.includes(appUser)||accounts.includes(redisUser)||hostnames.includes(raw.hostname)||databaseNames.includes(dbName)||roleNames.includes(dbName)||ports.includes(raw.appPort)||ports.includes(raw.redisPort)||services.includes(service)||services.includes(cacheService)||[runtimeRoot,dataRoot,configRoot].some(p=>paths.some(existing=>intersects(p,existing))))throw new Error('Customer allocation conflicts with existing reservation');
 const allocation={version:1 as const,customerId:id,environment:raw.environment,contractReference:raw.contractReference,hostname:raw.hostname,release:raw.release,profile:'full' as const,bootstrap:target,app:{host:'127.0.0.1',port:raw.appPort,service,runtimeRoot,user:appUser},redis:{host:'127.0.0.1',port:raw.redisPort,database:0,service:cacheService,user:redisUser},storage:{dataRoot,configRoot,uploads:dataRoot+'/uploads',objects:dataRoot+'/objects',cad:dataRoot+'/cad',aiVault:dataRoot+'/ai-credentials',aiMaster:configRoot+'/ai-master/credential-key',redis:dataRoot+'/redis'},initialCoreModules:['core','modules'],requestedVendorModules:[...standalone]};
 const inventoryDigest=createHash('sha256').update(JSON.stringify({approvedZone:inventory.approvedZone,hostnames:[...hostnames].sort(),databaseNames:[...databaseNames].sort(),roleNames:[...roleNames].sort(),listenPorts:[...ports].sort((a,b)=>a-b),reservedPaths:[...paths].sort(),serviceNames:[...services].sort(),osAccounts:[...accounts].sort()})).digest('hex');
 const digest=createHash('sha256').update(JSON.stringify({allocation,inventoryDigest})).digest('hex');
 return {status:'allocation_proposal_only' as const,allocation,inventoryDigest,digest};
}
export type CustomerInstallationPlan=ReturnType<typeof prepareCustomerInstallation>;

/** Config validation only; never prints environment contents or connects to a service. */
export function validateCustomerRuntimeEnvironment(plan:CustomerInstallationPlan,env:Readonly<Record<string,string|undefined>>){
 const a=plan.allocation,errors:string[]=[];
 try{verifyBootstrapConnection(a.bootstrap,env.DATABASE_URL??'');}catch{errors.push('DATABASE_URL target mismatch');}
 if(env.DIRECT_URL!==env.DATABASE_URL)errors.push('DIRECT_URL must match dedicated database');
 try{const u=new URL(env.REDIS_URL??'');if(u.protocol!=='redis:'||u.hostname!==a.redis.host||Number(u.port)!==a.redis.port||u.pathname!=='/0'||!u.password||u.search||u.hash)throw new Error();}catch{errors.push('REDIS_URL must identify the dedicated authenticated cache');}
 const expected:Record<string,string>={NODE_ENV:'production',IASSETSPRO_DEPLOYMENT_PROFILE:'full',HOSTNAME:'127.0.0.1',PORT:String(a.app.port),NEXT_PUBLIC_APP_URL:'https://'+a.hostname,APP_URL:'https://'+a.hostname,NEXTAUTH_URL:'https://'+a.hostname,CORS_ORIGIN:'https://'+a.hostname,STORAGE_PATH:a.storage.objects,FILE_UPLOAD_DIR:a.storage.uploads,IASSETSPRO_CAD_STORAGE_ROOT:a.storage.cad,IASSETSPRO_AI_CREDENTIAL_ROOT:a.storage.aiVault,IASSETSPRO_AI_CREDENTIAL_MASTER_FILE:a.storage.aiMaster};
 for(const [k,v] of Object.entries(expected))if(env[k]!==v)errors.push(k+' does not match allocation');
 const keys=['JWT_SECRET','NEXTAUTH_SECRET','ENCRYPTION_KEY','PM_CRON_SECRET','ESCALATION_SECRET'];
 const values=keys.map(k=>env[k]);
 for(const k of keys){const v=env[k];if(!v||! /^[a-f0-9]{64}$/i.test(v)||new Set(v.toLowerCase()).size<8)errors.push(k+' requires an independently generated 32-byte hex secret');}
 if(new Set(values.filter(Boolean).map(v=>v!.toLowerCase())).size!==keys.length)errors.push('Runtime secrets must be distinct');
 if(env.IASSETSPRO_INSTALLATION_ID!==undefined&&env.IASSETSPRO_INSTALLATION_ID!==a.customerId)errors.push('IASSETSPRO_INSTALLATION_ID does not match allocation');
 if(env.NEXT_PUBLIC_API_URL&&env.NEXT_PUBLIC_API_URL!=='https://'+a.hostname)errors.push('NEXT_PUBLIC_API_URL must be same-origin');
 if(env.CDN_BASE_URL&&env.CDN_BASE_URL!=='/api/files')errors.push('CDN_BASE_URL must be local');
 for(const k of ['S3_ENDPOINT','S3_BUCKET','WS_NOTIFY_URL','MQTT_BROKER_URL','DEFAULT_ADMIN_PASSWORD','PGHOST','PGPORT','PGDATABASE','PGUSER','PGOPTIONS','NODE_OPTIONS'])if(env[k])errors.push(k+' requires separate integration approval');
 return {status:errors.length?'configuration_rejected' as const:'configuration_matches_plan' as const,errors,planDigest:plan.digest};
}
