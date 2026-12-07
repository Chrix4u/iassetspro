import { NextRequest, NextResponse } from 'next/server';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { getUnavailableOperationalModules } from '@/lib/module-access.server';
import { DiagramTelemetryService } from '@/services/diagramTelemetry.service';

export async function GET(request: NextRequest) {
  try {
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!isAdmin(session)&&(!hasPermission(session,'digital_twin.view')||!hasPermission(session,'iot_devices.view')))return NextResponse.json({success:false,error:'Forbidden'},{status:403});
    const diagramId=request.nextUrl.searchParams.get('diagramId');
    if(!diagramId||diagramId.length>128)return NextResponse.json({success:false,error:'Valid diagramId is required'},{status:400});
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess||(await getUnavailableOperationalModules(['digital_twin','iot_sensors'])).length)return NextResponse.json({success:false,error:'Forbidden'},{status:403});
    const data=await DiagramTelemetryService.readOverlay(diagramId,scope);
    if(!data)return NextResponse.json({success:false,error:'Diagram not found'},{status:404});
    return NextResponse.json({success:true,data},{headers:{'Cache-Control':'no-store'}});
  } catch {
    return NextResponse.json({success:false,error:'Telemetry overlay unavailable'},{status:500});
  }
}
