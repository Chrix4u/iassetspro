import { Client } from 'pg';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
export type BootstrapTarget={database:string;host:string;port:number;owner:string;release:string};
const name=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
export function parseBootstrapTarget(raw:unknown):BootstrapTarget{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid bootstrap target');
 const x=raw as Record<string,unknown>;
 if(Object.keys(x).length!==5||!name(x.database)||!name(x.owner)||typeof x.host!=='string'||!['127.0.0.1','localhost'].includes(x.host)||typeof x.port!=='number'||!Number.isInteger(x.port)||x.port<1||x.port>65535||typeof x.release!=='string'||!/^[a-f0-9]{40}$/.test(x.release))throw new Error('Invalid local PostgreSQL bootstrap target');
 return {database:x.database,host:x.host,port:x.port,owner:x.owner,release:x.release};
}
export function verifyBootstrapConnection(target:BootstrapTarget,url:string,fixture=false){
 const u=new URL(url);
 if(!['postgres:','postgresql:'].includes(u.protocol)||!u.password||u.hash||u.hostname!==target.host||Number(u.port||5432)!==target.port||decodeURIComponent(u.pathname.slice(1))!==target.database||decodeURIComponent(u.username)!==target.owner||[...u.searchParams.keys()].some(k=>k!=='schema')||u.searchParams.getAll('schema').length>1||u.searchParams.has('schema')&&u.searchParams.get('schema')!=='public')throw new Error('Explicit database connection does not match bootstrap target');
 if(fixture?target.database!=='repairs_fresh_install_uat'||target.owner!=='repairs_fresh_owner':!target.database.startsWith('iassetspro_customer_')||target.owner!==target.database)throw new Error('Reserved dedicated customer database and owner required');
}
export type BootstrapObservation={database:string;currentUser:string;databaseOwner:string;privileged:boolean;objects:number;otherSessions:number};
export function requireEmptyBootstrapTarget(target:BootstrapTarget,observed:BootstrapObservation){
 if(observed.database!==target.database||observed.currentUser!==target.owner||observed.databaseOwner!==target.owner||observed.privileged)throw new Error('Dedicated non-privileged database owner required');
 if(observed.objects!==0||observed.otherSessions!==0)throw new Error('Database is not empty and exclusive; inspect manually without retrying');
 return createHash('sha256').update(JSON.stringify({target,observed})).digest('hex');
}
export async function bootstrapCustomerDatabase(target:BootstrapTarget,url:string,mode:'--preview'|'--apply',approved?:string,fixture=false){
 verifyBootstrapConnection(target,url,fixture);
 const client=new Client({connectionString:url,connectionTimeoutMillis:5000,statement_timeout:10000});await client.connect();
 try{
  const lock=await client.query<{locked:boolean}>("SELECT pg_try_advisory_lock(hashtext('iassetspro-customer-bootstrap-v1')) AS locked");
  if(!lock.rows[0]?.locked)throw new Error('Another bootstrap holds the target lock');
  const observed=(await client.query<BootstrapObservation>(`SELECT current_database() AS database, current_user AS "currentUser", pg_get_userbyid(d.datdba) AS "databaseOwner", (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)) AS privileged, (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema') AS objects, (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()) AS "otherSessions" FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()`)).rows[0];
  if(!observed)throw new Error('Target observation unavailable');
  const digest=requireEmptyBootstrapTarget(target,observed);
  if(mode==='--preview')return {mode,target,digest};
  if(mode!=='--apply'||approved!==digest)throw new Error('Exact reviewed bootstrap digest required');
  const env={...process.env,DATABASE_URL:url,DIRECT_URL:url,IASSETSPRO_DEPLOYMENT_PROFILE:'full'};
  const steps=[['x','--no-install','prisma','migrate','deploy'],['run','prisma/seed-constants.ts']];
  for(const args of steps){const result=spawnSync('bun',args,{env,stdio:'inherit',timeout:180000});if(result.status!==0)throw new Error('Bootstrap failed; inspect partially initialized database manually');}
  return {mode,target,digest,initialized:true};
 }finally{await client.end();}
}
