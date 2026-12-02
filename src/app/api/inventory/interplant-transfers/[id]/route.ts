import { NextRequest,NextResponse } from 'next/server';
import { getSession,hasPermission,isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { actInterplant } from '@/lib/inventory-interplant-transfer';
import { reject,relocationError } from '@/lib/inventory-relocation';
export async function PUT(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
 const session=getSession(request);if(!session)return reject(401,'Not authenticated');
 const body=await request.json().catch(()=>null);
 if(!body||!['approve','dispatch','receive','cancel'].includes(body.action))return reject(400,'Invalid transfer action');
 if(!isAdmin(session)&&!hasPermission(session,body.action==='approve'?'inventory_transfers.approve':'inventory_transfers.update'))return reject(403,'Transfer action permission required');
 const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
 const {id}=await params,data=await actInterplant(scope,session,id,body);
 return NextResponse.json({success:true,data});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
}
