import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { OPERATIONAL_INTEGRITY_SQL } from '@/lib/operational-integrity-query';

const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: NextRequest) {
  const session = getSession(request);
  if (!session) return NextResponse.json({success:false,error:'Authentication required'}, {status:401,headers});
  if (!isAdmin(session)) return NextResponse.json({success:false,error:'System administrator access required'}, {status:403,headers});
  const scope = await getPlantScope(request,session);
  if (!scope.isSystemWide || scope.denyAccess) return NextResponse.json({success:false,error:'The integrity audit requires explicit all-plant administrator scope'}, {status:403,headers});
  try {
    // No request-supplied SQL, parameters, table names or identifiers.
    // PostgreSQL enforces read-only access throughout this transaction.
    const rows=await db.$transaction(async tx=>{
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await tx.$executeRaw`SET LOCAL statement_timeout = '8000ms'`;
      return tx.$queryRawUnsafe<Array<{check_name:string;flagged:bigint}>>(OPERATIONAL_INTEGRITY_SQL);
    },{timeout:10000});
    const checks=rows.map(row=>({key:row.check_name,flagged:Number(row.flagged)}));
    if(checks.length!==13||checks.some(row=>!Number.isSafeInteger(row.flagged)||row.flagged<0)){
      throw new Error('Unexpected integrity result');
    }
    return NextResponse.json({success:true,data:{scope:'all_plants',checkedAt:new Date().toISOString(),checks,checksWithFindings:checks.filter(row=>row.flagged>0).length}}, {headers});
  } catch {
    return NextResponse.json({success:false,error:'Integrity audit could not complete. No operational records were changed.'}, {status:503,headers});
  }
}
