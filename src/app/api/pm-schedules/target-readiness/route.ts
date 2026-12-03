import { NextRequest,NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { PM_FREQUENCY_TYPES, LEGACY_PM_FREQUENCY_TYPES } from '@/lib/pm-frequency';
import { db } from '@/lib/db';
import { getSession,hasAnyPermission,isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { hasWorkOrderViewOverride } from '@/services/workOrderAccess.service';
type WorkOrderReviewRow={id:string;woNumber:string;title:string;status:string;assetName:string;assetTag:string|null;startBlocked:boolean;reason:string};
type ReviewRow={id:string;kind:string;assetId:string;assetName:string;assetTag:string;targetName:string|null;targetCode:string|null;targetType:string|null;title:string;reason:string};
export async function GET(request:NextRequest){
 try{
  const session=getSession(request);if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
  if(!isAdmin(session)&&!hasAnyPermission(session,['pm_schedules.view','pm_schedules.create','pm_schedules.update','pm_schedules.run','work_orders.view','work_orders.create','work_orders.update']))return NextResponse.json({success:false,error:'PM permission required'},{status:403});
  const scope=await getPlantScope(request,session);if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
  const page=Number(request.nextUrl.searchParams.get('page')||'1');
  if(!Number.isSafeInteger(page)||page<1||page>100000)return NextResponse.json({success:false,error:'Invalid page'},{status:400});
  const workOrderPage=Number(request.nextUrl.searchParams.get('workOrderPage')||'1');
  if(!Number.isSafeInteger(workOrderPage)||workOrderPage<1||workOrderPage>100000)return NextResponse.json({success:false,error:'Invalid work order page'},{status:400});
  const ids=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
  const filter=scope.isSystemWide?Prisma.empty:ids.length?Prisma.sql`AND a."plantId" IN (${Prisma.join(ids)})`:Prisma.sql`AND FALSE`;
  const assetId=request.nextUrl.searchParams.get('assetId');
  if(assetId!==null&&(!assetId.trim()||assetId.length>128))return NextResponse.json({success:false,error:'Invalid asset'},{status:400});
  const assetFilter=assetId?Prisma.sql`AND a.id=${assetId}`:Prisma.empty;
  const allowedFrequencies=[...PM_FREQUENCY_TYPES.map(row=>row.value),...LEGACY_PM_FREQUENCY_TYPES];
  const scheduleInvalid=Prisma.sql`s."recurrenceAuthority" NOT IN ('task','legacy_header') OR
    (s."recurrenceAuthority"='legacy_header' AND (s."frequencyType" NOT IN (${Prisma.join(allowedFrequencies)}) OR s."frequencyValue"<=0))`;
  const linkedInvalid=Prisma.sql`t."scheduleId" IS NOT NULL AND (parent.id IS NULL OR NOT parent."isActive" OR parent."assetId" IS DISTINCT FROM t."assetId" OR parent."componentId" IS DISTINCT FROM t."componentId")`;
  const cadenceInvalid=Prisma.sql`(t."scheduleId" IS NULL AND coalesce(t.basis,'') NOT IN ('calendar','meter')) OR
    (t."scheduleId" IS NOT NULL AND t."maintenanceMode" NOT IN ('tbm','ubm'))`;
  const cte=Prisma.sql`WITH review AS (
    SELECT s.id,'schedule'::text kind,s."assetId",a.name AS "assetName",a."assetTag",CASE WHEN c."assetId"=s."assetId" THEN c.name END AS "targetName",CASE WHEN c."assetId"=s."assetId" THEN c."componentCode" END AS "targetCode",CASE WHEN c."assetId"=s."assetId" THEN c."componentType" END AS "targetType",s.title,
    CASE WHEN c.id IS NULL THEN 'Missing registered part' WHEN c."assetId" IS DISTINCT FROM s."assetId" THEN 'Part belongs to another asset' WHEN c."componentType"<>'part' THEN 'Non-part target' WHEN c."lifecycleStatus"='uncommissioned' THEN 'Uncommissioned AI/draft part' WHEN c."lifecycleStatus"='decommissioned' THEN 'Decommissioned part' ELSE 'Unsupported schedule recurrence' END reason
    FROM pm_schedules s JOIN assets a ON a.id=s."assetId" LEFT JOIN component_registry c ON c.id=s."componentId"
    WHERE s."isActive" AND (c.id IS NULL OR c."assetId" IS DISTINCT FROM s."assetId" OR c."componentType"<>'part' OR c."lifecycleStatus" IN ('decommissioned','uncommissioned') OR (${scheduleInvalid})) ${filter} ${assetFilter}
    UNION ALL
    SELECT t.id,'assignment'::text kind,t."assetId",a.name AS "assetName",a."assetTag",CASE WHEN c."assetId"=t."assetId" THEN c.name END AS "targetName",CASE WHEN c."assetId"=t."assetId" THEN c."componentCode" END AS "targetCode",CASE WHEN c."assetId"=t."assetId" THEN c."componentType" END AS "targetType",coalesce(p.description,'PM assignment') title,
    CASE WHEN c.id IS NULL THEN 'Missing registered part' WHEN c."assetId" IS DISTINCT FROM t."assetId" THEN 'Part belongs to another asset' WHEN c."componentType"<>'part' THEN 'Non-part target' WHEN c."lifecycleStatus"='uncommissioned' THEN 'Uncommissioned AI/draft part' WHEN c."lifecycleStatus"='decommissioned' THEN 'Decommissioned part' WHEN (${linkedInvalid}) THEN 'Parent schedule inactive or mismatched' ELSE 'Unsupported task recurrence' END reason
    FROM pm_schedule_tasks t JOIN assets a ON a.id=t."assetId" LEFT JOIN component_registry c ON c.id=t."componentId" LEFT JOIN pm_tasks p ON p.id=t."pmTaskId" LEFT JOIN pm_schedules parent ON parent.id=t."scheduleId"
    WHERE t."isActive" AND (c.id IS NULL OR c."assetId" IS DISTINCT FROM t."assetId" OR c."componentType"<>'part' OR c."lifecycleStatus" IN ('decommissioned','uncommissioned') OR (${linkedInvalid}) OR (${cadenceInvalid})) ${filter} ${assetFilter}
  )`;
  const woFilter=scope.isSystemWide?Prisma.empty:ids.length?Prisma.sql`AND w."plantId" IN (${Prisma.join(ids)})`:Prisma.sql`AND FALSE`;
  const woReview=Prisma.sql`WITH review AS (
    SELECT w.id,w."woNumber",w.title,w.status,coalesce(a.name,'Asset identity requires review') AS "assetName",a."assetTag",
      (w."actualStart" IS NULL AND w.status<>'in_progress' AND NOT EXISTS(SELECT 1 FROM wo_time_logs t WHERE t."workOrderId"=w.id AND t.action IN ('start','resume'))) AS "startBlocked",
      CASE WHEN count(l.id)=0 THEN 'Missing registered part' WHEN count(l.id)<>1 THEN 'Multiple linked targets' ELSE 'Invalid or unavailable part target' END reason
    FROM work_orders w LEFT JOIN assets a ON a.id=w."assetId" AND a."plantId" IS NOT DISTINCT FROM w."plantId"
    LEFT JOIN work_order_components l ON l."workOrderId"=w.id LEFT JOIN component_registry c ON c.id=l."componentRegistryId"
    WHERE w.type='preventive' AND w.status NOT IN ('completed','verified','closed','cancelled') ${woFilter} ${assetId?Prisma.sql`AND w."assetId"=${assetId}`:Prisma.empty}
    GROUP BY w.id,a.name,a."assetTag"
    HAVING count(l.id)<>1 OR count(c.id) FILTER(WHERE c."assetId"=w."assetId" AND c."componentType"='part' AND coalesce(c."lifecycleStatus",'') NOT IN ('decommissioned','uncommissioned'))<>1
  )`;
  const data=await db.$transaction(async tx=>{
   const counts=await tx.$queryRaw<{kind:string;count:number}[]>(Prisma.sql`${cte} SELECT kind,count(*)::int count FROM review GROUP BY kind`);
   const rows=await tx.$queryRaw<ReviewRow[]>(Prisma.sql`${cte} SELECT * FROM review ORDER BY "assetTag",kind,id LIMIT 25 OFFSET ${(page-1)*25}`);
   let workOrderReview:null|{rows:WorkOrderReviewRow[];page:number;pageSize:number;total:number;startBlocked:number}=null;
   // A basic work-order view grant is relationship-scoped, not permission to enumerate plant work orders.
   if(hasWorkOrderViewOverride(session)){
    const [summary]=await tx.$queryRaw<{total:number;blocked:number}[]>(Prisma.sql`${woReview} SELECT count(*)::int total,count(*) FILTER(WHERE "startBlocked")::int blocked FROM review`);
    const woRows=await tx.$queryRaw<WorkOrderReviewRow[]>(Prisma.sql`${woReview} SELECT * FROM review ORDER BY "startBlocked" DESC,"woNumber",id LIMIT 25 OFFSET ${(workOrderPage-1)*25}`);
    workOrderReview={rows:woRows,page:workOrderPage,pageSize:25,total:summary.total,startBlocked:summary.blocked};
   }
   return {workOrderReview,rows,page,pageSize:25,total:counts.reduce((n,c)=>n+c.count,0),schedules:counts.find(c=>c.kind==='schedule')?.count??0,assignments:counts.find(c=>c.kind==='assignment')?.count??0,physicalMappingVerified:false};
  },{isolationLevel:'RepeatableRead'});
  return NextResponse.json({success:true,data},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return NextResponse.json({success:false,error:'Could not load PM target review'},{status:500});}
}
