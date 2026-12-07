import {spawnSync} from 'node:child_process';
import {lstatSync,statfsSync} from 'node:fs';
import {dirname} from 'node:path';
import type {CustomerInstallationPlan} from './customer-installation-plan';

type ProbeResult={status:number|null;stdout:string};
export type HostReservationProbe={run:(command:string,args:string[])=>ProbeResult;path:(path:string)=>'absent'|'present'|'unsafe';freeBytes:(path:string)=>number};
export const hostReservationProbe:HostReservationProbe={
 run(command,args){const r=spawnSync(command,args,{encoding:'utf8',timeout:5000,maxBuffer:4*1024*1024,env:{NODE_ENV:'production',PATH:'/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C',LC_ALL:'C'}});return {status:r.error?null:r.status,stdout:r.stdout??''};},
 path(path){
  // Check existing ancestors as well as the leaf: dangling symlinks are not free paths.
  const parents:string[]=[];for(let p=path;p!=='/';p=dirname(p))parents.unshift(p);
  for(const p of parents){let s;try{s=lstatSync(p);}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return 'absent';return 'unsafe';}
   if(s.isSymbolicLink()||!s.isDirectory()||s.uid!==0||(s.mode&0o022)!==0)return 'unsafe';
  }
  return 'present';
 },
 freeBytes(path){const s=statfsSync(path,{bigint:true});const bytes=Number(s.bavail*s.bsize);if(!Number.isSafeInteger(bytes)||bytes<0)throw new Error('Capacity observation unavailable');return bytes;},
};
export function parseListeningPorts(output:string):Set<number>{
 const result=new Set<number>();
 for(const line of output.trim().split('\n').filter(Boolean)){
  const fields=line.trim().split(/\s+/);const match=fields[3]?.match(/:(\d+)$/);
  if(fields[0]!=='LISTEN'||fields.length<5||!match)throw new Error('Unexpected socket inventory');
  const port=Number(match[1]);if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Unexpected listening port');result.add(port);
 }
 return result;
}
/** Read-only local host observations, never a reservation or startup authorization. */
export function checkCustomerHostReservation(plan:CustomerInstallationPlan,minimumFreeBytes:number,probe=hostReservationProbe){
 if(!Number.isSafeInteger(minimumFreeBytes)||minimumFreeBytes<1)throw new Error('Reviewed capacity minimum required');
 const a=plan.allocation,checks:Array<{check:string;status:'clear'|'conflict'|'unavailable'}>=[];
 const add=(check:string,status:'clear'|'conflict'|'unavailable')=>checks.push({check,status});
 let ports:Set<number>|undefined;
 try{const r=probe.run('/usr/sbin/ss',['-H','-ltn']);if(r.status===0)ports=parseListeningPorts(r.stdout);}catch{/* fail closed */}
 for(const [label,port] of [['app',a.app.port],['redis',a.redis.port]] as const)add(label+'_tcp_listener',!ports?'unavailable':ports.has(port)?'conflict':'clear');
 // A listening database port is only a prerequisite; it does not establish cluster identity.
 add('postgres_tcp_listener',!ports?'unavailable':ports.has(a.bootstrap.port)?'clear':'conflict');
 for(const [label,user] of [['app',a.app.user],['redis',a.redis.user]] as const){
  for(const kind of ['passwd','group']){try{const r=probe.run('/usr/bin/getent',[kind,user]);add(label+'_'+kind,r.status===0?'conflict':r.status===2&&!r.stdout.trim()?'clear':'unavailable');}catch{add(label+'_'+kind,'unavailable');}}
 }
 for(const [label,service] of [['app',a.app.service],['redis',a.redis.service]] as const){try{const r=probe.run('/usr/bin/systemctl',['show','--property=LoadState','--value',service]);const state=r.stdout.trim();add(label+'_service',r.status!==0||!state?'unavailable':state==='not-found'?'clear':'conflict');}catch{add(label+'_service','unavailable');}}
 for(const [label,path] of [['runtime',a.app.runtimeRoot],['data',a.storage.dataRoot],['config',a.storage.configRoot]] as const){try{const r=probe.path(path);add(label+'_path',r==='absent'?'clear':'conflict');}catch{add(label+'_path','unavailable');}}
 for(const [label,path] of [['runtime','/opt'],['data','/var/lib'],['config','/etc']] as const){try{const n=probe.freeBytes(path);add(label+'_capacity',Number.isSafeInteger(n)&&n>=minimumFreeBytes?'clear':'conflict');}catch{add(label+'_capacity','unavailable');}}
 return {status:checks.every(c=>c.status==='clear')?'local_host_checks_clear' as const:'local_host_checks_blocked' as const,planDigest:plan.digest,checks,notVerified:['database_cluster_and_name_reservation','dns_and_tls','firewall_and_network_policy','memory_and_workload_capacity','artifact_provenance','exclusive_deployment_lock','service_startup_and_recovery']};
}
