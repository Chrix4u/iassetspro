import {createHash} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import {checkCustomerHostReservation,type HostReservationProbe} from './customer-host-reservation';

export type HostAccount={name:string;home:string;shell:string};
export type HostDirectory={path:string;owner:string;group:string;mode:number};
export type HostAllocationOperations={
 probe:HostReservationProbe;
 createAccount:(account:HostAccount)=>void;
 createDirectory:(directory:HostDirectory)=>void;
 verifyAccount:(account:HostAccount)=>boolean;
 verifyDirectory:(directory:HostDirectory)=>boolean;
};

/** New host allocation only; no credential installation, runtime activation or deletion. */
export function reviewHostAllocation(plan:CustomerInstallationPlan,minimumFreeBytes:number){
 if(!Number.isSafeInteger(minimumFreeBytes)||minimumFreeBytes<1)throw new Error('Reviewed capacity minimum required');
 const a=plan.allocation,s=a.storage;
 const accounts=[a.app.user,a.redis.user].map(name=>({name,home:'/nonexistent',shell:'/usr/sbin/nologin'}));
 const dir=(path:string,mode:number,owner='root',group=owner):HostDirectory=>({path,owner,group,mode});
 const directories=[
  dir(a.app.runtimeRoot,0o755),dir(a.app.runtimeRoot+'/releases',0o755),
  dir(s.dataRoot,0o711),dir(s.dataRoot+'/app',0o711),dir(s.dataRoot+'/app/data',0o700,a.app.user),dir(s.uploads,0o700,a.app.user),dir(s.objects,0o700,a.app.user),dir(s.cad,0o700,a.app.user),dir(s.aiVault,0o700,a.app.user),dir(s.redis,0o700,a.redis.user),
  dir(s.configRoot,0o711),dir(s.configRoot+'/ai-master',0o700,a.app.user),
 ];
 const parents=['/opt/iassetspro-customers','/var/lib/iassetspro-customers','/etc/iassetspro-customers'];
 const body={version:1,planDigest:plan.digest,minimumFreeBytes,accounts,directories,parents};
 return {...body,allocationDigest:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}

/** Caller holds the common host deployment lock for the entire check/apply. */
export function executeHostAllocation(plan:CustomerInstallationPlan,minimumFreeBytes:number,mode:'--preview'|'--apply',ops:HostAllocationOperations,approved?:string){
 const review=reviewHostAllocation(plan,minimumFreeBytes);
 if(mode!=='--preview'&&mode!=='--apply')throw new Error('Explicit mode required');
 if(mode==='--apply'&&approved!==review.allocationDigest)throw new Error('Exact reviewed host allocation digest required');
 if(review.parents.some(p=>ops.probe.path(p)!=='present'))throw new Error('Existing safe shared customer parents required');
 const checks=checkCustomerHostReservation(plan,minimumFreeBytes,ops.probe);
 if(checks.status!=='local_host_checks_clear')throw new Error('Local host checks blocked; inspect reservations manually');
 if(mode==='--preview')return {...review,status:'host_allocation_review' as const,checks};
 try{
  for(const account of review.accounts){ops.createAccount(account);if(!ops.verifyAccount(account))throw new Error('Account verification failed');}
  for(const directory of review.directories){ops.createDirectory(directory);if(!ops.verifyDirectory(directory))throw new Error('Directory verification failed');}
 }catch{throw new Error('Host allocation incomplete or uncertain; inspect exact resources manually; never retry or delete automatically');}
 return {...review,status:'host_accounts_and_directories_allocated' as const,checks};
}
