import { NextRequest,NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession,hasAnyPermission,isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
type ReviewRow={id:string;kind:string;assetId:string;assetName:string;assetTag:string;targetName:string|null;targetCode:string|null;targetType:string|null;title:string;reason:string};
export async function GET(request:NextRequest){
 try{
  const session=getSession(request);if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
  if(!isAdmin(session)&&!hasAnyPermission(session,['pm_schedules.view','pm_schedules.create','pm_schedules.update','pm_schedules.run','work_orders.view','work_orders.create','work_orders.update']))return NextResponse.json({success:false,error:'PM permission required'},{status:403});
  const scope=await getPlantScope(request,session);if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
  const page=Number(request.nextUrl.searchParams.get('page')||'1');
  if(!Number.isSafeInteger(page)||page<1||page>100000)return NextResponse.json({success:false,error:'Invalid page'},{status:400});
  const ids=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
  const filter=scope.isSystemWide?Prisma.empty:ids.length?Prisma.sql`AND a."plantId" IN (${Prisma.join(ids)})`:Prisma.sql`AND FALSE`;
  const cte=Prisma.sql`WITH review AS (
    SELECT s.id,'schedule'::text kind,s."assetId",a.name AS "assetName",a."assetTag",c.name AS "targetName",c."componentCode" AS "targetCode",c."componentType" AS "targetType",s.title,
    CASE WHEN c.id IS NULL THEN 'Missing registered part' WHEN c."assetId" IS DISTINCT FROM s."assetId" THEN 'Part belongs to another asset' WHEN c."componentType"<>'part' THEN 'Non-part target' WHEN c."lifecycleStatus"='uncommissioned' THEN 'Uncommissioned AI/draft part' ELSE 'Decommissioned part' END reason
    FROM pm_schedules s JOIN assets a ON a.id=s."assetId" LEFT JOIN component_registry c ON c.id=s."componentId"
    WHERE s."isActive" AND (c.id IS NULL OR c."assetId" IS DISTINCT FROM s."assetId" OR c."componentType"<>'part' OR c."lifecycleStatus" IN ('decommissioned','uncommissioned')) ${filter}
    UNION ALL
    SELECT t.id,'assignment'::text kind,t."assetId",a.name AS "assetName",a."assetTag",c.name AS "targetName",c."componentCode" AS "targetCode",c."componentType" AS "targetType",coalesce(p.description,'PM assignment') title,
    CASE WHEN c.id IS NULL THEN 'Missing registered part' WHEN c."assetId" IS DISTINCT FROM t."assetId" THEN 'Part belongs to another asset' WHEN c."componentType"<>'part' THEN 'Non-part target' WHEN c."lifecycleStatus"='uncommissioned' THEN 'Uncommissioned AI/draft part' ELSE 'Decommissioned part' END reason
    FROM pm_schedule_tasks t JOIN assets a ON a.id=t."assetId" LEFT JOIN component_registry c ON c.id=t."componentId" LEFT JOIN pm_tasks p ON p.id=t."pmTaskId"
    WHERE t."scheduleId" IS NULL AND t."isActive" AND (c.id IS NULL OR c."assetId" IS DISTINCT FROM t."assetId" OR c."componentType"<>'part' OR c."lifecycleStatus" IN ('decommissioned','uncommissioned')) ${filter}
  )`;
  const data=await db.$transaction(async tx=>{
   const counts=await tx.$queryRaw<{kind:string;count:number}[]>(Prisma.sql`${cte} SELECT kind,count(*)::int count FROM review GROUP BY kind`);
   const rows=await tx.$queryRaw<ReviewRow[]>(Prisma.sql`${cte} SELECT * FROM review ORDER BY "assetTag",kind,id LIMIT 25 OFFSET ${(page-1)*25}`);
   return {rows,page,pageSize:25,total:counts.reduce((n,c)=>n+c.count,0),schedules:counts.find(c=>c.kind==='schedule')?.count??0,assignments:counts.find(c=>c.kind==='assignment')?.count??0,physicalMappingVerified:false};
  },{isolationLevel:'RepeatableRead'});
  return NextResponse.json({success:true,data},{headers:{'Cache-Control':'private, no-store'}});
 }catch(error){return NextResponse.json({success:false,error:'Could not load PM target review'},{status:500});}
}
