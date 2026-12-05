import { NextRequest, NextResponse } from 'next/server';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { getPlantScope,canAccessPlantStrict } from '@/lib/plant-scope';
import { canViewWorkOrder,hasWorkOrderViewOverride } from '@/services/workOrderAccess.service';
import { MaintenanceCopilotService } from '@/services/ai/maintenanceCopilot.service';

/**
 * POST /api/ai/copilot — Chat with the AI Maintenance Copilot
 *
 * Accepts a chat message from a technician and returns an intelligent
 * troubleshooting response with diagnostic steps, parts/tools, and
 * escalation recommendations.
 */
export async function POST(request: NextRequest) {
  try {
    const session = getSession(request);
    if (!session) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    if (!hasPermission(session, 'assets.view') && !isAdmin(session)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const { message, sessionId, assetId, workOrderId, language, context } = body;

    if (typeof message!=='string'||!message.trim()||message.length>10000||typeof sessionId!=='string'||!sessionId.trim()||sessionId.length>128) {
      return NextResponse.json(
        { success: false, error: 'message and sessionId are required' },
        { status: 400 },
      );
    }

    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return NextResponse.json({success:false,error:'Plant scope not authorized'},{status:403});
    let selectedAssetId:string|undefined;
    let plantId:string|undefined;
    if(workOrderId!==undefined&&workOrderId!==null&&workOrderId!==''){
      if(typeof workOrderId!=='string')return NextResponse.json({success:false,error:'Invalid work order ID'},{status:400});
      const wo=await db.workOrder.findUnique({where:{id:workOrderId},include:{teamMembers:true,maintenanceRequest:{select:{requestedBy:true}}}});
      if(!wo?.plantId||!canAccessPlantStrict(scope,wo.plantId)||!canViewWorkOrder(session,wo))
        return NextResponse.json({success:false,error:'Work order not accessible'},{status:403});
      plantId=wo.plantId;selectedAssetId=wo.assetId??undefined;
      if(assetId&&assetId!==selectedAssetId)return NextResponse.json({success:false,error:'Asset does not match work order'},{status:400});
    }
    if(assetId||selectedAssetId){
      const id=assetId||selectedAssetId;
      if(typeof id!=='string')return NextResponse.json({success:false,error:'Invalid asset ID'},{status:400});
      const asset=await db.asset.findUnique({where:{id},select:{id:true,plantId:true}});
      if(!asset?.plantId||!canAccessPlantStrict(scope,asset.plantId)||(plantId&&asset.plantId!==plantId))
        return NextResponse.json({success:false,error:'Asset not accessible'},{status:403});
      selectedAssetId=asset.id;plantId=asset.plantId;
    }
    const response = await MaintenanceCopilotService.chat({
      message,
      sessionId,
      technicianId: session.userId,
      assetId:selectedAssetId,
      plantId,
      allowAssetHistory:hasWorkOrderViewOverride(session),
      workOrderId,
      language,
      context,
    });

    return NextResponse.json({ success: true, data: response },{headers:{'Cache-Control':'private, no-store'}});
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Copilot chat failed';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
