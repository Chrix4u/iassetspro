import {createHash} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import {reviewHostAllocation,type HostAccount,type HostDirectory} from './customer-host-allocation';
import {validateStagedCustomerConfig} from './customer-config-package';
type InstallFile={source:string;path:string;owner:string;group:string;mode:number};
export type RuntimeInstallOperations={
 verifyAccount:(account:HostAccount)=>boolean;
 verifyDirectory:(directory:HostDirectory)=>boolean;
 verifySafeParent:(path:string)=>boolean;
 absent:(path:string)=>boolean;
 portsClear:()=>boolean;
 verifyArtifact:()=>string;
 installArtifact:(directory:string,sha256:string)=>void;
 installFile:(file:InstallFile,contents:Buffer)=>void;
 linkCurrent:(link:string,target:string)=>void;
};
export function reviewRuntimeInstallation(plan:CustomerInstallationPlan,files:Readonly<Record<string,Buffer>>,artifactSha256:string,minimumFreeBytes:number){
 if(!/^[a-f0-9]{64}$/.test(artifactSha256))throw new Error('Reviewed artifact checksum required');
 validateStagedCustomerConfig(plan,files);
 const a=plan.allocation,s=a.storage;
 const write=(source:string,path:string,mode:number,owner='root',group='root'):InstallFile=>({source,path,mode,owner,group});
 const destinations=[
  write('runtime.env',s.configRoot+'/runtime.env',0o600),
  write('redis.conf',s.configRoot+'/redis.conf',0o640,'root',a.redis.user),
  write('redis.acl',s.configRoot+'/redis.acl',0o640,'root',a.redis.user),
  write('credential-key',s.aiMaster,0o400,a.app.user,a.app.user),
  write(a.redis.service,'/etc/systemd/system/'+a.redis.service,0o644),
  write(a.app.service,'/etc/systemd/system/'+a.app.service,0o644),
 ];
 const releaseDir=a.app.runtimeRoot+'/releases/'+a.release,current=a.app.runtimeRoot+'/current';
 const configDigest=createHash('sha256').update(JSON.stringify(Object.keys(files).sort().map(name=>[name,createHash('sha256').update(files[name]).digest('hex')]))).digest('hex');
 const host=reviewHostAllocation(plan,minimumFreeBytes);
 const body={version:1,planDigest:plan.digest,hostAllocationDigest:host.allocationDigest,artifactSha256,configDigest,releaseDir,current,destinations};
 return {...body,installationDigest:createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}
/** Caller holds the same deployment lock for the entire operation. Never starts or enables services. */
export function executeRuntimeInstallation(plan:CustomerInstallationPlan,files:Readonly<Record<string,Buffer>>,artifactSha256:string,minimumFreeBytes:number,mode:'--preview'|'--apply',ops:RuntimeInstallOperations,approved?:string){
 const review=reviewRuntimeInstallation(plan,files,artifactSha256,minimumFreeBytes),host=reviewHostAllocation(plan,minimumFreeBytes);
 if(mode!=='--preview'&&mode!=='--apply')throw new Error('Explicit mode required');
 if(mode==='--apply'&&approved!==review.installationDigest)throw new Error('Exact reviewed installation digest required');
 if(![...host.parents,'/etc/systemd/system'].every(p=>ops.verifySafeParent(p))||!host.accounts.every(ops.verifyAccount)||!host.directories.every(ops.verifyDirectory))throw new Error('Reviewed host allocation not verified');
 if(!ops.portsClear()||![review.releaseDir,review.current,...review.destinations.map(f=>f.path)].every(ops.absent))throw new Error('Installation destination or port occupied');
 if(ops.verifyArtifact()!==artifactSha256)throw new Error('Artifact checksum mismatch');
 if(mode==='--preview')return {...review,status:'runtime_installation_review' as const};
 try{
  ops.installArtifact(review.releaseDir,artifactSha256);
  for(const f of review.destinations)ops.installFile(f,files[f.source]);
  ops.linkCurrent(review.current,review.releaseDir);
 }catch{throw new Error('Installation incomplete; inspect exact resources manually; never retry or delete automatically');}
 return {...review,status:'runtime_installed_not_started' as const};
}
