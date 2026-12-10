import {createHash} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import {renderCustomerOrigin,reviewCustomerOrigin} from './customer-origin';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export type ProxySnapshot=Record<string,string>;
/** Parse the effective nginx -T file sections. Keep contents private; report only digests. */
export function parseProxySnapshot(dump:string):ProxySnapshot{
 const marker=/^# configuration file (\/[^\r\n:]+):\r?$/gm,sections=[...dump.matchAll(marker)];
 if(!sections.length)throw new Error('Effective proxy configuration unavailable');
 const result:ProxySnapshot=Object.create(null);
 for(let i=0;i<sections.length;i++){
  const m=sections[i],path=m[1],body=dump.slice(m.index!+m[0].length,sections[i+1]?.index??dump.length).trim();
  if(Object.hasOwn(result,path))throw new Error('Duplicate effective configuration section');
  result[path]=body;
 }
 return result;
}
export function proxySnapshotDigest(snapshot:ProxySnapshot){return hash(JSON.stringify(Object.keys(snapshot).sort().map(p=>[p,hash(snapshot[p])])));}
export function assertProxyAddition(before:ProxySnapshot,after:ProxySnapshot,expected:ProxySnapshot){
 const keys=Object.keys(expected);
 if(keys.some(p=>Object.hasOwn(before,p))||Object.keys(after).length!==Object.keys(before).length+keys.length||Object.entries(before).some(([p,v])=>after[p]!==v)||keys.some(p=>after[p]!==expected[p].trim()))throw new Error('Combined proxy configuration differs from exclusive reviewed addition');
}
/** Conservative literal/wildcard conflict scan; regex/dynamic names require separate host review. */
export function assertNoHostnameConflict(snapshot:ProxySnapshot,hostname:string){
 for(const body of Object.values(snapshot)){
  const cleaned=body.replace(/#[^\r\n]*/g,'');
  for(const match of cleaned.matchAll(/(?:^|[;{}\n])\s*server_name\s+([^;]+);/g)){
   for(const raw of match[1].trim().split(/\s+/)){
    const name=raw.replace(/^["']|["']$/g,'').toLowerCase();
    if(name.startsWith('~')||name.includes('$'))throw new Error('Dynamic or regex hostname requires separate review');
    if(name===hostname||name==='.'+hostname||name.startsWith('*.')&&hostname.endsWith(name.slice(1))||name.startsWith('.')&&hostname.endsWith(name)||name.endsWith('.*')&&hostname.startsWith(name.slice(0,-1)))throw new Error('Existing hostname or wildcard conflicts with customer');
   }
  }
 }
}
export type OriginActivationOperations={
 snapshot:()=>Promise<ProxySnapshot>;
 verifyInputs:()=>Promise<void>;
 prepareFiles:()=>Promise<void>;
 publishConfig:()=>Promise<void>;
 quarantineConfig:()=>Promise<void>;
 reload:()=>Promise<void>;
 verifyHttps:()=>Promise<void>;
};
export async function activateCustomerOrigin(plan:CustomerInstallationPlan,review:ReturnType<typeof reviewCustomerOrigin>,vhostDirectory:string,baselineDigest:string,recoveryEvidenceDigest:string,mode:'--preview'|'--apply',ops:OriginActivationOperations,approved?:string){
 if(!/^[a-f0-9]{64}$/.test(recoveryEvidenceDigest)||!/^[a-f0-9]{64}$/.test(baselineDigest)||!/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/.test(vhostDirectory)||vhostDirectory.split('/').some(p=>p==='.'||p==='..')||review.planDigest!==plan.digest)throw new Error('Exact reviewed proxy baseline and destination required');
 const t=renderCustomerOrigin(plan),vhost=vhostDirectory+'/'+t.vhostName,body={version:1,originDigest:review.originDigest,baselineDigest,recoveryEvidenceDigest,vhost,include:t.includePath};
 const activationDigest=hash(JSON.stringify(body));
 if(mode!=='--preview'&&mode!=='--apply'||mode==='--apply'&&approved!==activationDigest)throw new Error('Exact reviewed activation digest required');
 await ops.verifyInputs();
 const before=await ops.snapshot();
 if(proxySnapshotDigest(before)!==baselineDigest)throw new Error('Proxy baseline changed; review required');
 assertNoHostnameConflict(before,plan.allocation.hostname);
 const expected={[vhost]:t.config,[t.includePath]:t.proxy};
 if(Object.keys(expected).some(p=>Object.hasOwn(before,p)))throw new Error('Origin destination already included');
 if(mode==='--preview')return {...body,activationDigest,status:'origin_activation_review' as const};
 let attemptedPublish=false,attemptedReload=false;
 try{
  await ops.prepareFiles();
  if(proxySnapshotDigest(await ops.snapshot())!==baselineDigest)throw new Error('Proxy baseline changed during staging');
  attemptedPublish=true;await ops.publishConfig();
  assertProxyAddition(before,await ops.snapshot(),expected);
  attemptedReload=true;await ops.reload();
  await ops.verifyHttps();
  return {...body,activationDigest,status:'origin_https_active' as const};
 }catch{
  if(attemptedPublish){
   try{
    await ops.quarantineConfig();
    if(proxySnapshotDigest(await ops.snapshot())!==baselineDigest)throw new Error('Original proxy baseline no longer matches');
    if(attemptedReload)await ops.reload();
   }catch{throw new Error('Origin activation failed; proxy rollback uncertain; operator inspection required');}
  }
  throw new Error('Origin activation failed; candidate configuration not published or quarantined; verify actual routing and retained files manually');
 }
}
