import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';

export async function GET(request: NextRequest) {
  const session=getSession(request);
  if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
  if(!isAdmin(session)&&!['assets.view','assets.view_all','assets.update','digital_twin.manage'].some(p=>hasPermission(session,p)))
    return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
  try {
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
    const page=Number(request.nextUrl.searchParams.get('page')||'1');
    const filter=request.nextUrl.searchParams.get('filter')||'identity';
    if(!Number.isSafeInteger(page)||page<1||page>100000||!['identity','location','parts','cad','all'].includes(filter))
      return NextResponse.json({success:false,error:'Invalid review filter or page'},{status:400});
    const ids=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
    const plant=scope.isSystemWide?Prisma.empty:ids.length?Prisma.sql`AND a."plantId" IN (${Prisma.join(ids)})`:Prisma.sql`AND FALSE`;
    const cte=Prisma.sql`WITH readiness AS (
      SELECT a.id,a.name,a."assetTag",
        (nullif(btrim(a.manufacturer),'') IS NOT NULL AND nullif(btrim(a.model),'') IS NOT NULL AND nullif(btrim(a."serialNumber"),'') IS NOT NULL) AS "identityRecorded",
        EXISTS(SELECT 1 FROM asset_functional_location_assignments x
          JOIN functional_locations l ON l.id=x."functionalLocationId"
          JOIN hierarchy_systems s ON s.id=l."hierarchySystemId"
          JOIN hierarchy_levels h ON h.id=l."hierarchyLevelId"
          WHERE x."assetId"=a.id AND x."endedAt" IS NULL AND l."plantId"=a."plantId"
          AND l.status='active' AND s."isPrimary" AND s."isActive" AND h."isActive" AND h."allowAssetAssignment"
          AND x."hierarchySystemId"=s.id AND h."hierarchySystemId"=s.id) AS "hasPrimaryLocation",
        EXISTS(SELECT 1 FROM component_registry c WHERE c."assetId"=a.id AND c."componentType"='part' AND coalesce(c."lifecycleStatus",'') NOT IN ('decommissioned','uncommissioned')) AS "hasParts",
        EXISTS(SELECT 1 FROM asset_models m WHERE m."assetId"=a.id AND m."filePath" LIKE '/api/smart-anatomy/models/%' AND m."isActive") AS "hasApprovedPrivateModel"
      FROM assets a WHERE a."isActive" ${plant}
    )`;
    const where=filter==='identity'?Prisma.sql`WHERE NOT "identityRecorded"`:filter==='location'?Prisma.sql`WHERE NOT "hasPrimaryLocation"`:filter==='parts'?Prisma.sql`WHERE NOT "hasParts"`:filter==='cad'?Prisma.sql`WHERE NOT "hasApprovedPrivateModel"`:Prisma.empty;
    const data=await db.$transaction(async tx=>{
      const [summary]=await tx.$queryRaw<{total:number;identityRecorded:number;hasPrimaryLocation:number;hasParts:number;hasApprovedPrivateModel:number}[]>(Prisma.sql`${cte} SELECT count(*)::int total,count(*) FILTER(WHERE "identityRecorded")::int "identityRecorded",count(*) FILTER(WHERE "hasPrimaryLocation")::int "hasPrimaryLocation",count(*) FILTER(WHERE "hasParts")::int "hasParts",count(*) FILTER(WHERE "hasApprovedPrivateModel")::int "hasApprovedPrivateModel" FROM readiness`);
      const [count]=await tx.$queryRaw<{total:number}[]>(Prisma.sql`${cte} SELECT count(*)::int total FROM readiness ${where}`);
      const rows=await tx.$queryRaw<{id:string;name:string;assetTag:string;identityRecorded:boolean;hasPrimaryLocation:boolean;hasParts:boolean;hasApprovedPrivateModel:boolean}[]>(Prisma.sql`${cte} SELECT * FROM readiness ${where} ORDER BY "assetTag",id LIMIT 25 OFFSET ${(page-1)*25}`);
      return {summary,rows,total:count.total,page,pageSize:25,physicalAcceptanceCertified:false};
    },{isolationLevel:'RepeatableRead'});
    return NextResponse.json({success:true,data},{headers:{'Cache-Control':'private, no-store'}});
  }catch{return NextResponse.json({success:false,error:'Could not load asset setup review'},{status:500});}
}
