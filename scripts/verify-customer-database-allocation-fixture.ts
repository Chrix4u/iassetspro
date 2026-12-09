import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {Client} from 'pg';
import {prepareCustomerInstallation} from '../src/lib/customer-installation-plan';
import {allocateCustomerDatabase,databaseAllocationReview} from '../src/lib/customer-database-allocation';

/** Hosted CI only; the service container is discarded by GitHub Actions. */
async function main(){
 const sha=process.env.GITHUB_SHA;
 if(process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'||!sha||!/^[a-f0-9]{40}$/.test(sha)||process.env.IASSETSPRO_ALLOCATION_FIXTURE!=='1')throw new Error('Hosted allocation fixture required');
 const admin=new Client({host:'127.0.0.1',port:5432,database:'postgres',user:'repairs_uat',password:'repairs_uat_pass',connectionTimeoutMillis:5000,statement_timeout:30000});
 await admin.connect();
 try{
  const observed=(await admin.query("SELECT (pg_control_system()).system_identifier::text AS cluster, EXISTS (SELECT 1 FROM pg_database WHERE datname='repairs_uat') AS fixture")).rows[0];
  assert.equal(observed.fixture,true);
  const cluster=String(observed.cluster);
  const plan=prepareCustomerInstallation({version:1,customerId:'allocation-fixture',hostname:'allocation-fixture.example.test',environment:'staging',release:sha,databasePort:5432,appPort:3101,redisPort:6401,contractReference:'fixture'},{version:1,approvedZone:'example.test',hostnames:[],databaseNames:[],roleNames:[],listenPorts:[5432],reservedPaths:[],serviceNames:[],osAccounts:[]});
  const name=plan.allocation.bootstrap.database;
  const password=randomBytes(32).toString('hex'),url='postgresql://'+name+':'+password+'@127.0.0.1:5432/'+name;
  const query=(sql:string,values?:unknown[])=>admin.query(sql,values);
  const preview=await allocateCustomerDatabase(query,plan,cluster,url,'--preview');
  assert.equal(preview.digest,databaseAllocationReview(plan,cluster).digest);
  await assert.rejects(allocateCustomerDatabase(query,plan,cluster,url,'--apply','0'.repeat(64)),/reviewed allocation digest/);
  const result=await allocateCustomerDatabase(query,plan,cluster,url,'--apply',preview.digest);
  assert.equal(result.status,'database_allocated');
  const role=(await admin.query("SELECT rolcanlogin AS login,NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication OR rolbypassrls) AS restricted,rolpassword LIKE 'SCRAM-SHA-256$%' AS scram,NOT EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid) AS independent FROM pg_authid r WHERE rolname=$1",[name])).rows[0];
  assert.deepEqual(role,{login:true,restricted:true,scram:true,independent:true});
  const database=(await admin.query("SELECT pg_get_userbyid(datdba) AS owner,datallowconn AS connections,NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(datacl,acldefault('d',datdba))) WHERE grantee=0) AS private FROM pg_database WHERE datname=$1",[name])).rows[0];
  assert.deepEqual(database,{owner:name,connections:true,private:true});
  const customer=new Client({connectionString:url,connectionTimeoutMillis:5000,statement_timeout:5000});
  await customer.connect();
  try{const row=(await customer.query("SELECT current_database() AS database,current_user AS owner")).rows[0];assert.deepEqual(row,{database:name,owner:name});}finally{await customer.end();}
  await assert.rejects(allocateCustomerDatabase(query,plan,cluster,url,'--preview'),/already exists/);
  console.log('Isolated PostgreSQL allocation, private database ACL, restricted owner, SCRAM verifier, login, and replay refusal passed.');
 }finally{await admin.end();}
}
main().catch(()=>{console.error('Isolated allocation acceptance failed; no credentials emitted.');process.exitCode=1;});
