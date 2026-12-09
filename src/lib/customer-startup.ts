import {createHash} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import {reviewRuntimeInstallation} from './customer-runtime-installation';
import {parseFirstAdminIdentity,type FirstAdminIdentity} from './customer-first-admin';
export type StartupOperations={
 verifyInstalled:(review:ReturnType<typeof reviewRuntimeInstallation>)=>Promise<void>;
 inspectDatabase:(identity:FirstAdminIdentity)=>Promise<{administratorId?:string;state:string}>;
 verifyInactive:()=>Promise<void>;
 reloadAndVerifyUnits:()=>Promise<void>;
 start:(service:string)=>Promise<void>;
 verifyRedis:()=>Promise<void>;
 verifyApplication:()=>Promise<void>;
 stop:(service:string)=>Promise<void>;
};
export function reviewCustomerStartup(plan:CustomerInstallationPlan,installationDigest:string,identity:FirstAdminIdentity){
 if(!/^[a-f0-9]{64}$/.test(installationDigest))throw new Error('Reviewed installation digest required');
 const body={version:1,planDigest:plan.digest,installationDigest,identity:parseFirstAdminIdentity(identity),services:[plan.allocation.redis.service,plan.allocation.app.service]};
 return {...body,startupDigest:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}
export async function executeCustomerStartup(plan:CustomerInstallationPlan,files:Readonly<Record<string,Buffer>>,artifactChecksum:string,minimum:number,identity:FirstAdminIdentity,mode:'--preview'|'--apply',ops:StartupOperations,approved?:string){
 const installed=reviewRuntimeInstallation(plan,files,artifactChecksum,minimum),review=reviewCustomerStartup(plan,installed.installationDigest,identity);
 if(mode!=='--preview'&&mode!=='--apply'||mode==='--apply'&&approved!==review.startupDigest)throw new Error('Exact reviewed startup digest required');
 await ops.verifyInstalled(installed);
 await ops.verifyInactive();
 const db=await ops.inspectDatabase(review.identity);
 if(db.state!=='first_admin_ready'||!db.administratorId)throw new Error('First administrator must already be established; do not expose first-run registration');
 if(mode==='--preview')return {...review,status:'startup_review' as const,administratorId:db.administratorId};
 const attempted:string[]=[];
 try{
  await ops.reloadAndVerifyUnits();
  await ops.verifyInactive();
  attempted.push(review.services[0]);await ops.start(review.services[0]);await ops.verifyRedis();
  attempted.push(review.services[1]);await ops.start(review.services[1]);await ops.verifyApplication();await ops.verifyRedis();
 }catch{
  const failures:string[]=[];
  for(const service of attempted.reverse())try{await ops.stop(service);}catch{failures.push(service);}
  throw new Error(failures.length?'Startup failed; exact customer stop could not be verified; inspect manually':'Startup failed; attempted customer services stopped; inspect manually, do not retry automatically');
 }
 return {...review,status:'loopback_runtime_started' as const,administratorId:db.administratorId};
}
