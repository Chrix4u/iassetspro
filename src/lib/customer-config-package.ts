import {createHash,randomBytes} from 'node:crypto';
import {closeSync,constants,fsyncSync,lstatSync,mkdirSync,openSync,realpathSync,writeFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {validateCustomerRuntimeEnvironment,type CustomerInstallationPlan} from './customer-installation-plan';
import {renderCustomerInstallationUnits} from './customer-installation-units';

const redisUser='iassetspro';
const secret=()=>randomBytes(32).toString('hex');
/** A new installation only. Never use this generator to rotate existing credentials. */
export function buildCustomerConfigPackage(plan:CustomerInstallationPlan){
 return renderCustomerConfigPackage(plan,{databasePassword:secret(),redisPassword:secret(),aiMaster:randomBytes(32),JWT_SECRET:secret(),NEXTAUTH_SECRET:secret(),ENCRYPTION_KEY:secret(),PM_CRON_SECRET:secret(),ESCALATION_SECRET:secret()});
}

type PackageSecrets={databasePassword:string;redisPassword:string;aiMaster:Buffer;JWT_SECRET:string;NEXTAUTH_SECRET:string;ENCRYPTION_KEY:string;PM_CRON_SECRET:string;ESCALATION_SECRET:string};
/** Reconstruct the exact supported configuration; never add arbitrary runtime overrides. */
function renderCustomerConfigPackage(plan:CustomerInstallationPlan,secrets:PackageSecrets){
 const a=plan.allocation,b=a.bootstrap,origin='https://'+a.hostname;
 const {databasePassword,redisPassword,aiMaster}=secrets;
 const db='postgresql://'+b.owner+':'+databasePassword+'@'+b.host+':'+b.port+'/'+b.database+'?schema=public';
 const env:Record<string,string>={DATABASE_URL:db,DIRECT_URL:db,REDIS_URL:'redis://'+redisUser+':'+redisPassword+'@'+a.redis.host+':'+a.redis.port+'/0',NODE_ENV:'production',IASSETSPRO_DEPLOYMENT_PROFILE:'full',IASSETSPRO_INSTALLATION_ID:a.customerId,HOSTNAME:'127.0.0.1',PORT:String(a.app.port),NEXT_PUBLIC_APP_URL:origin,APP_URL:origin,NEXTAUTH_URL:origin,CORS_ORIGIN:origin,STORAGE_PATH:a.storage.objects,FILE_UPLOAD_DIR:a.storage.uploads,IASSETSPRO_CAD_STORAGE_ROOT:a.storage.cad,IASSETSPRO_AI_CREDENTIAL_ROOT:a.storage.aiVault,IASSETSPRO_AI_CREDENTIAL_MASTER_FILE:a.storage.aiMaster,JWT_SECRET:secrets.JWT_SECRET,NEXTAUTH_SECRET:secrets.NEXTAUTH_SECRET,ENCRYPTION_KEY:secrets.ENCRYPTION_KEY,PM_CRON_SECRET:secrets.PM_CRON_SECRET,ESCALATION_SECRET:secrets.ESCALATION_SECRET};
 const report=validateCustomerRuntimeEnvironment(plan,env);
 if(report.errors.length)throw new Error('Generated configuration rejected');
 const generated=[databasePassword,redisPassword,aiMaster.toString('hex'),...['JWT_SECRET','NEXTAUTH_SECRET','ENCRYPTION_KEY','PM_CRON_SECRET','ESCALATION_SECRET'].map(k=>env[k])];
 if(aiMaster.length!==32||new Set(generated).size!==generated.length||generated.some(v=>! /^[a-f0-9]{64}$/.test(v)||new Set(v).size<8))throw new Error('Independent random secrets required');
 // All fields are derived from validated plan values or hex; no shell evaluation is required.
 if(Object.entries(env).some(([k,v])=>! /^[A-Z0-9_]+$/.test(k)||! /^[A-Za-z0-9_:/?=.%@-]+$/.test(v)))throw new Error('Unsafe environment value');
 const redisHash=createHash('sha256').update(redisPassword).digest('hex');
 // Dedicated instance only: disable anonymous access and administrative/destructive database-wide commands.
 const acl='user default reset off\nuser '+redisUser+' reset on #'+redisHash+' ~* &* +@all -@admin -flushall -flushdb -migrate -swapdb -restore +info\n';
 const files:Record<string,string|Buffer>={
  'runtime-env.json':JSON.stringify(env,null,2)+'\n',
  'runtime.env':Object.entries(env).map(([k,v])=>k+'='+v).join('\n')+'\n',
  'redis.acl':acl,
  'credential-key':aiMaster,
 };
 for(const f of renderCustomerInstallationUnits(plan).files)files[f.name]=f.content;
 const names=Object.keys(files).sort();
 const result={status:'private_configuration_staged' as const,planDigest:plan.digest,customerId:a.customerId,release:a.release,files:[...names,'package.json']};
 files['package.json']=JSON.stringify({version:1,...result},null,2)+'\n';
 return {files,result};
}
/** Recheck an existing staged package byte-for-byte; no new random values are created. */
export function validateStagedCustomerConfig(plan:CustomerInstallationPlan,files:Readonly<Record<string,Buffer>>){
 const env=JSON.parse(files['runtime-env.json'].toString('utf8')) as Record<string,string>;
 const db=new URL(env.DATABASE_URL),redis=new URL(env.REDIS_URL);
 const expected=renderCustomerConfigPackage(plan,{databasePassword:db.password,redisPassword:redis.password,aiMaster:files['credential-key'],JWT_SECRET:env.JWT_SECRET,NEXTAUTH_SECRET:env.NEXTAUTH_SECRET,ENCRYPTION_KEY:env.ENCRYPTION_KEY,PM_CRON_SECRET:env.PM_CRON_SECRET,ESCALATION_SECRET:env.ESCALATION_SECRET});
 if(Object.keys(files).length!==Object.keys(expected.files).length||Object.entries(expected.files).some(([name,value])=>!Buffer.isBuffer(files[name])||!files[name].equals(Buffer.isBuffer(value)?value:Buffer.from(value))))throw new Error('Staged configuration differs from the exact reviewed template');
 return expected.result;
}
/** Exclusive private staging, no overwrite, activation, service installation or credential output. */
export function stageCustomerConfigPackage(plan:CustomerInstallationPlan,reviewedDigest:string,root:string,uid:number){
 if(plan.digest!==reviewedDigest)throw new Error('Reviewed plan digest required');
 const s=lstatSync(root);
 if(!isAbsolute(root)||realpathSync(root)!==root||!s.isDirectory()||s.uid!==uid||(s.mode&0o077)!==0)throw new Error('Canonical private operator directory required');
 const {files,result}=buildCustomerConfigPackage(plan);
 const dest=join(root,'configuration-package');
 mkdirSync(dest,{mode:0o700});
 // If any write fails, leave the incomplete directory for manual reconciliation; never overwrite or regenerate.
 for(const [name,value] of Object.entries(files)){
  const fd=openSync(join(dest,name),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
  try{writeFileSync(fd,value);fsyncSync(fd);}finally{closeSync(fd);}
 }
 for(const directory of [dest,root]){
  const fd=openSync(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  try{fsyncSync(fd);}finally{closeSync(fd);}
 }
 return result;
}
