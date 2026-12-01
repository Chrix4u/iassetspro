import { NextRequest, NextResponse } from 'next/server';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { relocationError } from '@/lib/inventory-relocation';
import { decideRequest } from '@/lib/inventory-request-integrity';
import { notifyUser } from '@/lib/notifications';
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!hasPermission(session, 'material_requisitions.approve')&&!isAdmin(session))return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
    const scope=await getPlantScope(request,session);if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
    const {id}=await params,body=await request.json().catch(()=>null);
    if(!body||typeof body!=='object')return NextResponse.json({success:false,error:'Invalid request decision'},{status:400});
    const data=await decideRequest(id,'approve',typeof body.notes==='string'?body.notes.trim().slice(0,2000):'',scope,session);
    if(data.requestedById!==session.userId){
      await notifyUser(data.requestedById,'inv_request_approved','Inventory Request Approved','Your request '+data.requestNumber+' has been approved','inventory_request',id,'inventory-requests').catch(()=>{});
    }
    return NextResponse.json({success:true,data});
  }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not process inventory request':message},{status});}
}
