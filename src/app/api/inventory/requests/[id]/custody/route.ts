import { NextRequest, NextResponse } from 'next/server';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { parseCustody,processRequestCustody } from '@/lib/inventory-request-custody';
import { reject,relocationError } from '@/lib/inventory-relocation';
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    const session=getSession(request);
    if(!session)return reject(401,'Not authenticated');
    const input=parseCustody(await request.json().catch(()=>null));
    const permission=input.action==='issue'?'material_requisitions.issue':'inventory.reserve';
    if(!isAdmin(session)&&!hasPermission(session,permission))return reject(403,'Store custody permission required');
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
    const {id}=await params;
    const data=await processRequestCustody(id,input,scope,session);
    return NextResponse.json({success:true,data});
  }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not process inventory custody':message},{status});}
}
