import {createHash} from 'node:crypto';
import type {PrismaClient,Prisma} from '@prisma/client';
import {hash} from 'bcryptjs';
import {verifyBootstrapConnection,type BootstrapTarget} from './customer-database-bootstrap';

export type InitialAdmin={username:string;email:string;fullName:string;password:string};
export type FirstAdminIdentity=Omit<InitialAdmin,'password'>;
export type MigrationEvidence={name:string;checksum:string}[];
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const text=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length>0&&x.length<=max&&!/[\u0000-\u001f\u007f]/.test(x)&&x.trim()===x;
export function parseInitialAdmin(raw:unknown):InitialAdmin{
 if(!object(raw)||Object.keys(raw).length!==4||!text(raw.username,64)||! /^[A-Za-z0-9._-]{3,64}$/.test(raw.username)||!text(raw.email,254)||raw.email!==raw.email.toLowerCase()||! /^\S+@\S+\.\S+$/.test(raw.email)||!text(raw.fullName,160)||typeof raw.password!=='string'||Buffer.byteLength(raw.password,'utf8')>72||raw.password.length<16||!/[A-Z]/.test(raw.password)||!/[a-z]/.test(raw.password)||!/[0-9]/.test(raw.password)||! /[^A-Za-z0-9]/.test(raw.password)||/[\u0000-\u001f\u007f]/.test(raw.password))throw new Error('Private initial administrator identity and strong password required');
 return {username:raw.username,email:raw.email,fullName:raw.fullName,password:raw.password};
}
export function initialAdminIdentity(admin:InitialAdmin):FirstAdminIdentity{return {username:admin.username,email:admin.email,fullName:admin.fullName};}
export function parseFirstAdminIdentity(raw:unknown):FirstAdminIdentity{
 if(!object(raw)||Object.keys(raw).length!==3||!text(raw.username,64)||! /^[A-Za-z0-9._-]{3,64}$/.test(raw.username)||!text(raw.email,254)||raw.email!==raw.email.toLowerCase()||! /^\S+@\S+\.\S+$/.test(raw.email)||!text(raw.fullName,160))throw new Error('Exact first administrator identity required');
 return {username:raw.username,email:raw.email,fullName:raw.fullName};
}
type DbIdentity={database:string;owner:string;currentUser:string;restricted:boolean;privateDb:boolean;otherSessions:number};
type AdminRow={id:string;username:string;email:string;fullName:string;status:string;isVendorAdmin:boolean;userRoles:{role:{slug:string}}[]};
export type CommissioningObservation={identity:DbIdentity;migrations:{name:string;checksum:string;finished:boolean;rolledBack:boolean}[];modules:{code:string;isSystemLicensed:boolean;companyModules:{id:string}[]}[];adminRole:boolean;users:AdminRow[];operationalCounts:number[]};
export function validateCommissioningObservation(target:BootstrapTarget,migrations:MigrationEvidence,obs:CommissioningObservation,expected?:FirstAdminIdentity){
 const i=obs.identity;
 if(i.database!==target.database||i.owner!==target.owner||i.currentUser!==target.owner||!i.restricted||!i.privateDb||i.otherSessions!==0)throw new Error('Dedicated private database must be verified and exclusive');
 if(!migrations.length||new Set(migrations.map(m=>m.name)).size!==migrations.length||migrations.some(m=>! /^[0-9a-f]{64}$/.test(m.checksum))||obs.migrations.length!==migrations.length||migrations.some(m=>!obs.migrations.some(r=>r.name===m.name&&r.checksum===m.checksum&&r.finished&&!r.rolledBack)))throw new Error('Exact completed migration history required');
 if(!obs.adminRole||obs.modules.length<=2||!['core','modules'].every(code=>obs.modules.some(m=>m.code===code))||obs.modules.some(m=>!['core','modules'].includes(m.code)&&(m.isSystemLicensed||m.companyModules.length>0))||obs.operationalCounts.length!==9||obs.operationalCounts.some(n=>n!==0))throw new Error('Fresh core-only installation required');
 if(!expected){if(obs.users.length!==0)throw new Error('First administrator already exists or target is not fresh');return {state:'uninitialized' as const};}
 const user=obs.users[0];
 if(obs.users.length!==1||!user||user.username!==expected.username||user.email!==expected.email||user.fullName!==expected.fullName||user.status!=='active'||user.isVendorAdmin||user.userRoles.length!==1||user.userRoles[0].role.slug!=='admin')throw new Error('Exact active non-vendor first administrator required before startup');
 return {state:'first_admin_ready' as const,administratorId:user.id};
}
async function observe(tx:Prisma.TransactionClient):Promise<CommissioningObservation>{
 const identity=(await tx.$queryRaw<DbIdentity[]>`SELECT current_database() AS database,pg_get_userbyid(d.datdba) AS owner,current_user AS "currentUser",NOT(r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=r.oid)) AS restricted,NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) WHERE grantee=0) AS "privateDb",(SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()) AS "otherSessions" FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()`)[0];
 const migrations=await tx.$queryRaw<CommissioningObservation['migrations']>`SELECT migration_name AS name,checksum,finished_at IS NOT NULL AS finished,rolled_back_at IS NOT NULL AS "rolledBack" FROM public._prisma_migrations`;
 const modules=await tx.systemModule.findMany({select:{code:true,isSystemLicensed:true,companyModules:{select:{id:true}}}});
 const adminRole=Boolean(await tx.role.findUnique({where:{slug:'admin'},select:{id:true}}));
 const users=await tx.user.findMany({take:2,select:{id:true,username:true,email:true,fullName:true,status:true,isVendorAdmin:true,userRoles:{select:{role:{select:{slug:true}}}}}});
 const operationalCounts=await Promise.all([tx.companyProfile.count(),tx.plant.count(),tx.department.count(),tx.asset.count(),tx.componentRegistry.count(),tx.workOrder.count(),tx.maintenanceRequest.count(),tx.inventoryItem.count(),tx.tool.count()]);
 return {identity,migrations,modules,adminRole,users,operationalCounts};
}
export function firstAdminReview(target:BootstrapTarget,migrations:MigrationEvidence,identity:FirstAdminIdentity){
 return createHash('sha256').update(JSON.stringify({version:1,target,migrations,identity})).digest('hex');
}
/** Root operator path: same database advisory lock as first-admin HTTP route, never elevates an existing account. */
export async function commissionFirstAdmin(db:PrismaClient,target:BootstrapTarget,url:string,migrations:MigrationEvidence,raw:unknown,mode:'--preview'|'--apply',approved?:string){
 verifyBootstrapConnection(target,url);
 const admin=parseInitialAdmin(raw),identity=initialAdminIdentity(admin),digest=firstAdminReview(target,migrations,identity);
 if(mode!=='--preview'&&mode!=='--apply'||mode==='--apply'&&approved!==digest)throw new Error('Exact reviewed first-admin digest required');
 return db.$transaction(async tx=>{
  if(mode==='--preview')await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(476293812::bigint)`;
  validateCommissioningObservation(target,migrations,await observe(tx));
  if(mode==='--preview')return {status:'first_admin_review' as const,digest,identity};
  const role=await tx.role.findUniqueOrThrow({where:{slug:'admin'},select:{id:true}});
  const user=await tx.user.create({data:{...identity,passwordHash:await hash(admin.password,12),status:'active',isVendorAdmin:false,userRoles:{create:{roleId:role.id}}},select:{id:true}});
  return {status:'first_admin_created' as const,digest,identity,administratorId:user.id};
 },{isolationLevel:'Serializable',timeout:30000});
}
export async function inspectCommissioningDatabase(db:PrismaClient,target:BootstrapTarget,url:string,migrations:MigrationEvidence,identity:FirstAdminIdentity){
 verifyBootstrapConnection(target,url);
 return db.$transaction(async tx=>{
  await tx.$executeRaw`SET TRANSACTION READ ONLY`;
  return validateCommissioningObservation(target,migrations,await observe(tx),identity);
 },{isolationLevel:'RepeatableRead',timeout:15000});
}
