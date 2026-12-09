/** Offline initial administrator commissioning; does not start a web listener. */
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../src/lib/create-postgres-adapter';
import {parseListeningPorts} from '../src/lib/customer-host-reservation';
import {commissionFirstAdmin} from '../src/lib/customer-first-admin';
import {loadCommissioningInputs,migrationEvidence,verifiedOperatorRelease,withDeploymentLock,command} from './customer-commissioning-inputs';
async function main(){
 const [root,mode,digest,...extra]=process.argv.slice(2);
 if(process.getuid?.()!==0||!root||extra.length||!(mode==='--preview'&&!digest||mode==='--apply'&&/^[a-f0-9]{64}$/.test(digest??'')))throw new Error('Private root invocation required');
 await withDeploymentLock(async()=>{
  const {plan,env,json}=loadCommissioningInputs(root),a=plan.allocation;
  const ports=parseListeningPorts(command('/usr/sbin/ss',['-H','-ltn']));
  if(ports.has(a.app.port)||ports.has(a.redis.port)||!ports.has(a.bootstrap.port))throw new Error('First administrator requires stopped customer services and local database');
  const migrations=migrationEvidence(verifiedOperatorRelease(a.release));
  const admin=json('first-admin.json',8192);
  const db=new PrismaClient({adapter:createAdapter(env.DATABASE_URL)});
  try{console.log(JSON.stringify(await commissionFirstAdmin(db,a.bootstrap,env.DATABASE_URL,migrations,admin,mode as '--preview'|'--apply',digest),null,2));}finally{await db.$disconnect();}
 });
}
main().catch(()=>{console.error('First administrator commissioning refused or unconfirmed; inspect private evidence; do not retry automatically.');process.exitCode=1;});
