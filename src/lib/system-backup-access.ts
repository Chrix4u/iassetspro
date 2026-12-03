import {NextRequest,NextResponse} from 'next/server';
import {getSession,isAdmin,type SessionData} from '@/lib/auth';
import {getPlantScope} from '@/lib/plant-scope';

// These exports and recovery controls are installation-wide, not plant reports.
export async function authorizeSystemBackup(request:NextRequest):Promise<{ok:true;session:SessionData}|{ok:false;response:NextResponse}>{
  const session=getSession(request);
  if(!session)return {ok:false,response:NextResponse.json({success:false,error:'Authentication required'},{status:401})};
  if(!isAdmin(session))return {ok:false,response:NextResponse.json({success:false,error:'System administrator access required'},{status:403})};
  const scope=await getPlantScope(request,session);
  if(scope.denyAccess||!scope.isSystemWide||scope.isScoped)
    return {ok:false,response:NextResponse.json({success:false,error:'Select All plants as a system administrator before accessing installation-wide backup tools'},{status:403})};
  return {ok:true,session};
}
export const OPERATOR_RECOVERY_REQUIRED='Full PostgreSQL and private engineering-file recovery is operator-managed. Use a verified encrypted backup and an isolated recovery drill; partial JSON exports cannot restore live data.';
