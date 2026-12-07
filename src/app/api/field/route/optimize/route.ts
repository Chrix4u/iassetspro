import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getFieldHistoryScope } from '@/lib/field-history-scope';
import { FieldIntelligenceService, FieldInputError, FieldAssetUnavailableError } from '@/services/fieldIntelligence.service';
export async function POST(request: NextRequest) {
  try {
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    const scope=await getFieldHistoryScope(request,session);
    if(!scope)return NextResponse.json({success:false,error:'Forbidden'},{status:403});
    let body;try{body=await request.json();}catch{return NextResponse.json({success:false,error:'Invalid request'},{status:400});}
    if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({success:false,error:'Invalid request'},{status:400});
    const data=await FieldIntelligenceService.optimizeRoute(body.startLat,body.startLon,body.assetIds,scope.assets);
    return NextResponse.json({success:true,data},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    const status=error instanceof FieldInputError?400:error instanceof FieldAssetUnavailableError?404:500;
    return NextResponse.json({success:false,error:status===500?'Route optimization failed':status===404?'Route assets unavailable':(error as Error).message},{status});
  }
}
