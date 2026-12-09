import {createHash,createHmac,pbkdf2Sync,randomBytes} from 'node:crypto';
import type {CustomerInstallationPlan} from './customer-installation-plan';
import {verifyBootstrapConnection} from './customer-database-bootstrap';

export type AllocationQuery = (sql:string,values?:unknown[])=>Promise<{rows:Record<string,unknown>[]}>;
export function databaseAllocationReview(plan:CustomerInstallationPlan,clusterId:string){
 if(!/^[1-9][0-9]{0,19}$/.test(clusterId))throw new Error('Reviewed PostgreSQL cluster identifier required');
 const target=plan.allocation.bootstrap;
 if(target.host!=='127.0.0.1'||target.owner!==target.database||!/^iassetspro_customer_[a-z][a-z0-9_]{0,29}$/.test(target.database))throw new Error('Dedicated customer database required');
 const digest=createHash('sha256').update(JSON.stringify({version:1,planDigest:plan.digest,clusterId,target})).digest('hex');
 return {status:'database_allocation_review' as const,clusterId,target,planDigest:plan.digest,digest};
}
// Accept only high-entropy generated hex secrets, so the SCRAM computation needs no SASLprep normalization.
export function makeCustomerScramVerifier(password:string,salt=randomBytes(16)){
 if(!/^[a-f0-9]{64}$/.test(password)||new Set(password).size<8||salt.length!==16)throw new Error('Generated database password required');
 const salted=pbkdf2Sync(password,salt,4096,32,'sha256');
 const clientKey=createHmac('sha256',salted).update('Client Key').digest();
 const storedKey=createHash('sha256').update(clientKey).digest('base64');
 const serverKey=createHmac('sha256',salted).update('Server Key').digest('base64');
 return `SCRAM-SHA-256$4096:${salt.toString('base64')}$${storedKey}:${serverKey}`;
}
/** Allocate only an unused reserved database/role in the reviewed cluster. Never delete, reuse or repair partial resources. */
export async function allocateCustomerDatabase(query:AllocationQuery,plan:CustomerInstallationPlan,clusterId:string,customerUrl:string,mode:'--preview'|'--apply',approved?:string){
 const review=databaseAllocationReview(plan,clusterId),target=review.target;
 verifyBootstrapConnection(target,customerUrl);
 const password=decodeURIComponent(new URL(customerUrl).password);
 const verifier=makeCustomerScramVerifier(password);
 if(mode==='--apply'&&approved!==review.digest)throw new Error('Exact reviewed allocation digest required');
 if(mode!=='--preview'&&mode!=='--apply')throw new Error('Invalid allocation mode');
 const observation=(await query("SELECT current_database() AS database, (pg_control_system()).system_identifier::text AS cluster, r.rolsuper AS privileged, inet_server_addr()::text AS address, inet_server_port() AS port FROM pg_roles r WHERE r.rolname=current_user")).rows[0];
 if(!observation||observation.database!=='postgres'||observation.cluster!==clusterId||observation.privileged!==true||(observation.address!=='127.0.0.1/32'&&observation.address!=='127.0.0.1')||observation.port!==target.port)throw new Error('Reviewed PostgreSQL cluster not proven');
 const lock=(await query("SELECT pg_try_advisory_lock(hashtext('iassetspro-customer-allocation-v1')) AS locked")).rows[0];
 if(lock?.locked!==true)throw new Error('Allocation lock unavailable');
 try{
  const exists=(await query('SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname=$1) AS database, EXISTS (SELECT 1 FROM pg_roles WHERE rolname=$1) AS role',[target.database])).rows[0];
  if(!exists||exists.database!==false||exists.role!==false)throw new Error('Database or role already exists; manual reconciliation required');
  if(mode==='--preview')return review;
  const identifier='"'+target.database+'"'; // strictly validated reserved identifier
  try{
   await query(`CREATE ROLE ${identifier} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`);
   await query(`CREATE DATABASE ${identifier} OWNER ${identifier} TEMPLATE template0 ALLOW_CONNECTIONS false`);
   await query(`REVOKE ALL ON DATABASE ${identifier} FROM PUBLIC`);
   await query(`ALTER DATABASE ${identifier} ALLOW_CONNECTIONS true`);
   // The only login enablement is the final step, after the database public grants are revoked.
   await query(`ALTER ROLE ${identifier} LOGIN PASSWORD '${verifier}'`);
  }catch{throw new Error('Allocation incomplete or outcome uncertain; inspect reserved role and database manually. Never retry or delete automatically.');}
  return {...review,status:'database_allocated' as const};
 }finally{await query("SELECT pg_advisory_unlock(hashtext('iassetspro-customer-allocation-v1'))");}
}
