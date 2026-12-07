import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getFieldHistoryScope } from '@/lib/field-history-scope';
import { FieldIntelligenceService, FieldInputError } from '@/services/fieldIntelligence.service';
const numeric=(s:string|null,fallback?:number)=>s===null?(fallback??NaN):s.trim()?Number(s):NaN;
export async function GET(request: NextRequest) {
  try {
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    const scope=await getFieldHistoryScope(request,session);
    if(!scope)return NextResponse.json({success:false,error:'Forbidden'},{status:403});
    const p=request.nextUrl.searchParams;
    const assets=await FieldIntelligenceService.findNearbyAssets(numeric(p.get('lat')),numeric(p.get('lon')),numeric(p.get('radius'),500),numeric(p.get('limit'),20),scope.assets,scope.orders);
    return NextResponse.json({success:true,data:assets},{headers:{'Cache-Control':'no-store'}});
  } catch(error) {
    return NextResponse.json({success:false,error:error instanceof FieldInputError?error.message:'Nearby asset search failed'},{status:error instanceof FieldInputError?400:500});
  }
}
