import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { materialReportFacts,summarizeMaterialReport } from '@/lib/material-reconciliation-report';
import { getSession, isAdmin, hasPermission } from '@/lib/auth';
import { getPlantScope, applyPlantScope, canAccessPlantStrict } from '@/lib/plant-scope';

// GET /api/repairs/material-requests/reconciliation-report
// Generates a material reconciliation report with summary stats and detail list
// Supports filtering by date range, plant, item
export async function GET(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (!hasPermission(session, 'work_orders.dashboard') && !isAdmin(session)) {
      return NextResponse.json({ success: false, error: 'Insufficient permissions' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    const plantId = searchParams.get('plantId');
    const itemName = searchParams.get('itemName');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const plantScope = await getPlantScope(request, session);
    if (plantScope.denyAccess) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const where: Record<string, unknown> = {};
    if (plantId) {
      const conflictsWithSelectedPlant = Boolean(
        plantScope.isScoped && plantScope.plantId && plantScope.plantId !== plantId,
      );
      if (conflictsWithSelectedPlant || !canAccessPlantStrict(plantScope, plantId)) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
      where.plantId = plantId;
    } else {
      applyPlantScope(where, plantScope);
    }

    if (itemName) where.itemName = { contains: itemName };

    const dateFilter: Record<string, unknown> = {};
    if (startDate) dateFilter.gte = new Date(startDate);
    if (endDate) dateFilter.lte = new Date(endDate);
    if (Object.keys(dateFilter).length > 0) where.issuedAt = dateFilter;

    where.status = { in: ['issued', 'picking', 'closed', 'partially_returned', 'fully_returned'] };

    // Both the recorded request and its authoritative WO must be in scope.
    // The joined inventory identity is never disclosed for a plant mismatch.
    if(where.plantId!==undefined)where.workOrder={plantId:where.plantId};
    if ((startDate&&!Number.isFinite(new Date(startDate).getTime()))||
        (endDate&&!Number.isFinite(new Date(endDate).getTime())))
      return NextResponse.json({success:false,error:'Invalid report date'},{status:400});
    const {records,allRecords}=await db.$transaction(async tx=>{
      const records=await tx.repairMaterialRequest.findMany({
        where,
        include:{
          requestedBy:{select:{id:true,fullName:true,username:true}},
          issuedByUser:{select:{id:true,fullName:true}},
          workOrder:{select:{id:true,woNumber:true,title:true,status:true,plantId:true}},
          item:{select:{id:true,itemCode:true,name:true,unitOfMeasure:true,plantId:true}},
        },
        orderBy:[{issuedAt:'desc'},{id:'desc'}],
        skip:(page-1)*limit,take:limit,
      });
      const allRecords=await tx.repairMaterialRequest.findMany({where,select:{
        itemName:true,unit:true,status:true,quantityRequested:true,quantityIssued:true,quantityReturned:true,
        consumedQty:true,wastedQty:true,unitCost:true,plantId:true,
        workOrder:{select:{plantId:true}},item:{select:{plantId:true}},
      }});
      return {records,allRecords};
    },{isolationLevel:'RepeatableRead'});
    const report=summarizeMaterialReport(allRecords);
    const details=records.map(r=>{
      const f=materialReportFacts(r);
      return {id:r.id,itemName:f.scopeConflict?'Inventory identity requires review':r.itemName,
        itemCode:f.scopeConflict?null:r.item?.itemCode,
        woNumber:r.workOrder.woNumber,woTitle:r.workOrder.title,status:r.status,
        issuedQty:f.issuedQty,consumedQty:f.consumedQty,wastedQty:f.wastedQty,returnedQty:f.returnedQty,
        outstandingQty:f.outstandingQty,reconciliationRate:f.reconciliationRate,consumptionRate:f.consumptionRate,wasteRate:f.wasteRate,
        isReconciled:f.isReconciled,reviewReason:f.reviewReason,unit:r.unit,unitCost:f.scopeConflict?null:r.unitCost,
        totalCost:f.scopeConflict||!f.hasCost?null:f.totalCost,
        consumedCost:f.scopeConflict||!f.hasCost?null:f.consumedCost,
        wastedCost:f.scopeConflict||!f.hasCost?null:f.wastedCost,
        requestedBy:r.requestedBy?.fullName,issuedBy:r.issuedByUser?.fullName,pickedBy:r.pickedBy,
        pickedAt:r.pickedAt,issuedAt:r.issuedAt,plantId:r.plantId,
      };
    });
    const total=allRecords.length,pagination={page,limit,total,totalPages:Math.ceil(total/limit)};
    return NextResponse.json({success:true,data:{...report,details,pagination},pagination},{headers:{'Cache-Control':'private, no-store'}});
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to generate reconciliation report';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
