import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canReadInventoryLocations } from '@/lib/inventory-location-ownership';
import { reject, relocationError } from '@/lib/inventory-relocation';

const statuses=['allocation_mismatch','invalid_quantity','missing_location','unconfirmed_location','foreign_location','inactive_location','inactive_item','book_ready'] as const;
type Status=typeof statuses[number];
type ReadinessRow={id:string;itemCode:string;name:string;plantId:string;plantName:string;locationId:string|null;locationName:string|null;availableQty:number|null;unitOfMeasure:string;allocationCount:number;status:Status};

export async function GET(request:NextRequest){
  try{
    const session=getSession(request);
    if(!session)return reject(401,'Not authenticated');
    if(!canReadInventoryLocations(session))return reject(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return reject(403,'Access denied');
    const page=Number(request.nextUrl.searchParams.get('page')||'1');
    if(!Number.isSafeInteger(page)||page<1||page>100000)return reject(400,'Invalid page');
    const filter=request.nextUrl.searchParams.get('status')||'needs_review';
    if(filter!=='all'&&filter!=='needs_review'&&!statuses.includes(filter as Status))return reject(400,'Invalid readiness filter');
    const search=(request.nextUrl.searchParams.get('search')||'').trim().slice(0,200);
    const ids=scope.isScoped&&scope.plantId?[scope.plantId]:scope.accessiblePlantIds;
    const scoped=scope.isSystemWide?Prisma.empty:ids.length?Prisma.sql`AND i."plantId" IN (${Prisma.join(ids)})`:Prisma.sql`AND FALSE`;
    const searched=search?Prisma.sql`AND (position(lower(${search}) in lower(i."itemCode"))>0 OR position(lower(${search}) in lower(i.name))>0)`:Prisma.empty;
    const cte=Prisma.sql`WITH readiness AS (
      SELECT i.id,i."itemCode",i.name,i."plantId",p.name AS "plantName",i."locationId",
        CASE WHEN l."plantId"=i."plantId" THEN l.name ELSE NULL END AS "locationName",
        CASE WHEN i."currentStock">=0 AND i."currentStock"<'Infinity'::double precision THEN i."currentStock" ELSE NULL END AS "availableQty",
        i."unitOfMeasure",a.bucket_count::int AS "allocationCount",
        CASE
          WHEN a.bucket_count<>1 OR a.match_count<>1 THEN 'allocation_mismatch'
          WHEN NOT (i."currentStock">=0 AND i."currentStock"<'Infinity'::double precision) THEN 'invalid_quantity'
          WHEN i."locationId" IS NULL THEN 'missing_location'
          WHEN l.id IS NULL OR l."plantId" IS NULL THEN 'unconfirmed_location'
          WHEN l."plantId"<>i."plantId" THEN 'foreign_location'
          WHEN NOT l."isActive" THEN 'inactive_location'
          WHEN NOT i."isActive" THEN 'inactive_item'
          ELSE 'book_ready'
        END AS status
      FROM "inventory_items" i JOIN "plants" p ON p.id=i."plantId"
      LEFT JOIN "inventory_locations" l ON l.id=i."locationId"
      CROSS JOIN LATERAL (
        SELECT count(*) AS bucket_count,count(*) FILTER (WHERE
          ROW(x."plantId",x."locationId",x."availableQty",x."unitOfMeasure",x."isActive")
          IS NOT DISTINCT FROM ROW(i."plantId",i."locationId",i."currentStock",i."unitOfMeasure",i."isActive")
        ) AS match_count FROM "inventory_stock_allocations" x WHERE x."itemId"=i.id
      ) a WHERE TRUE ${scoped} ${searched}
    )`;
    const selected=filter==='all'?Prisma.empty:filter==='needs_review'?Prisma.sql`WHERE status<>'book_ready'`:Prisma.sql`WHERE status=${filter}`;
    const pageSize=25;
    const data=await db.$transaction(async tx=>{
      const counts=await tx.$queryRaw<{status:Status;count:number}[]>(Prisma.sql`${cte} SELECT status,count(*)::int AS count FROM readiness GROUP BY status`);
      const items=await tx.$queryRaw<ReadinessRow[]>(Prisma.sql`${cte} SELECT * FROM readiness ${selected} ORDER BY "itemCode",id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`);
      const total=counts.reduce((sum,row)=>sum+row.count,0);
      const ready=counts.find(row=>row.status==='book_ready')?.count??0;
      const matching=filter==='all'?total:filter==='needs_review'?total-ready:counts.find(row=>row.status===filter)?.count??0;
      return {items,counts,total,ready,needsReview:total-ready,matching,page,pageSize,mode:'single_location_projection',physicalCountVerified:false,splitTransfersEnabled:false};
    },{isolationLevel:'RepeatableRead'});
    return NextResponse.json({success:true,data});
  }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not load allocation readiness':message},{status});}
}
