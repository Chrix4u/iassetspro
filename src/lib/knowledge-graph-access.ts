import {NextRequest,NextResponse} from 'next/server';
import {getSession,isAdmin} from '@/lib/auth';
import {getPlantScope,canAccessPlantStrict} from '@/lib/plant-scope';

// The graph spans people, stock, work orders, equipment and telemetry.
// Until per-domain projections exist, a generic asset grant is insufficient.
export async function authorizeKnowledgeGraph(request:NextRequest):Promise<{ok:true;plantId:string|undefined}|{ok:false;response:NextResponse}>{
  const session=getSession(request);
  if(!session)return {ok:false,response:NextResponse.json({success:false,error:'Authentication required'},{status:401})};
  if(!isAdmin(session))return {ok:false,response:NextResponse.json({success:false,error:'System administrator access required for cross-domain knowledge graph'},{status:403})};
  const scope=await getPlantScope(request,session);
  const requested=request.nextUrl.searchParams.get('plantId');
  if(scope.denyAccess||(requested!==null&&(!requested.trim()||requested.length>128))||
    (requested!==null&&!canAccessPlantStrict(scope,requested))||
    (!scope.isSystemWide&&(!scope.isScoped||!scope.plantId)))
    return {ok:false,response:NextResponse.json({success:false,error:'Plant scope is not authorized'},{status:403})};
  return {ok:true,plantId:requested??scope.plantId??undefined};
}
