import {NextRequest,NextResponse} from 'next/server';
import {getSession,hasPermission,isAdmin} from '@/lib/auth';
import {getPlantScope} from '@/lib/plant-scope';
import {editLocation,editError} from '@/lib/functional-location/edit-service';
export async function PATCH(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 const session=getSession(request);
 if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
 if(!isAdmin(session)&&!hasPermission(session,'assets.functional_locations.manage'))return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
 try{
  const scope=await getPlantScope(request,session);
  if(scope.denyAccess)return NextResponse.json({success:false,error:'Plant access denied'},{status:403});
  const {id}=await params;
  const data=await editLocation(id,await request.json(),session.userId,scope,isAdmin(session)||session.roles.includes('plant_manager'));
  return NextResponse.json({success:true,data});
 }catch(error){const e=editError(error);return NextResponse.json({success:false,error:e.message},{status:e.status});}
}
