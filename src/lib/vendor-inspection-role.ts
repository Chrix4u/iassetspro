import type { Prisma, PrismaClient } from '@prisma/client';
import type { InspectionEndpoint } from './vendor-inspection-target';
export type InspectionRoleObservation={database:string;username:string;privileged:boolean;canWrite:boolean;outsideReadScope:boolean;completionReadable:boolean};
export function requireInspectionRole(endpoint:InspectionEndpoint,observation:InspectionRoleObservation|undefined){
 if(!observation||observation.database!==endpoint.database||observation.username!==endpoint.user||observation.privileged||observation.canWrite||observation.outsideReadScope||!observation.completionReadable)throw new Error('Dedicated least-privilege inspection role required');
}
export async function verifyInspectionRole(tx:Prisma.TransactionClient,endpoint:InspectionEndpoint){
 const rows=await tx.$queryRaw<InspectionRoleObservation[]>`SELECT current_database() AS database, current_user AS username,
  (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR d.datdba=r.oid OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) OR has_database_privilege(current_user,current_database(),'CREATE')) AS privileged,
  (EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' AND has_schema_privilege(current_user,n.oid,'CREATE')) OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' AND ((c.relkind IN ('r','p','v','m','f') AND (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES'))) OR (c.relkind='S' AND has_sequence_privilege(current_user,c.oid,'USAGE,UPDATE'))))) AS "canWrite",
  EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' AND c.relkind IN ('r','p','v','m','f') AND NOT (n.nspname='public' AND c.relname IN ('company_profile','system_modules','company_modules','audit_logs')) AND (has_table_privilege(current_user,c.oid,'SELECT') OR has_any_column_privilege(current_user,c.oid,'SELECT'))) AS "outsideReadScope",
 (SELECT bool_and(has_column_privilege(current_user,'public.audit_logs',field,'SELECT')) FROM unnest(ARRAY['entityId','entityType','userId','newValues','createdAt']) AS field) AS "completionReadable"
 FROM pg_roles r JOIN pg_database d ON d.datname=current_database() WHERE r.rolname=current_user`;
 requireInspectionRole(endpoint,rows[0]);
}
export async function preflightInspectionRole(db:PrismaClient,endpoint:InspectionEndpoint){return db.$transaction(async tx=>{await tx.$executeRaw`SET TRANSACTION READ ONLY`;await tx.$executeRaw`SET LOCAL statement_timeout = '10000ms'`;await verifyInspectionRole(tx,endpoint);},{isolationLevel:'RepeatableRead',timeout:15000});}
