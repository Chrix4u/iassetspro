/** Read-only observation of a separately established database admission fence.
 * Never changes CONNECT grants, terminates sessions, or stops services.
 * PostgreSQL superusers are outside this fence and must remain coordinated by
 * the trusted infrastructure operator. An application or database-owner
 * login is not a dedicated executor.
 */
import type {PrismaClient} from '@prisma/client';
export type OwnerFenceObservation={database:string;username:string;restricted:boolean;otherLogins:number;otherSessions:number};
export function requireOwnerDatabaseFence(o:OwnerFenceObservation|undefined,database:string,username:string){
 if(!o||o.database!==database||o.username!==username||o.restricted!==true||o.otherLogins!==0||o.otherSessions!==0)throw new Error('Separately established exclusive owner mutation fence required');
}
export async function assertOwnerDatabaseFence(db:PrismaClient,database:string,username:string){
 const rows=await db.$queryRaw<OwnerFenceObservation[]>`SELECT current_database() AS database,current_user AS username,
 (r.rolcanlogin AND NOT(r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR d.datdba=r.oid OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)) AND has_database_privilege(current_user,current_database(),'CONNECT')) AS restricted,
 (SELECT count(*)::int FROM pg_roles x WHERE x.rolcanlogin AND NOT x.rolsuper AND x.oid<>r.oid AND has_database_privilege(x.oid,d.oid,'CONNECT')) AS "otherLogins",
 (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()) AS "otherSessions"
 FROM pg_roles r JOIN pg_database d ON d.datname=current_database() WHERE r.rolname=current_user`;
 requireOwnerDatabaseFence(rows.length===1?rows[0]:undefined,database,username);
}
