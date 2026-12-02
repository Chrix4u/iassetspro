import { NextRequest,NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { reviewTransitLoss } from '@/lib/inventory-interplant-transfer';
import { reject,relocationError } from '@/lib/inventory-relocation';
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
  const session=getSession(request);if(!session)return reject(401,'Not authenticated');
  const body=await request.json().catch(()=>null);
  if(!body||typeof body!=='object')return reject(400,'Loss disposition details required');
  const scope=await getPlantScope(request,session),{id}=await params;
  const data=await reviewTransitLoss(scope,session,id,body);
  return NextResponse.json({success:true,data},{status:body.action==='request'?201:200});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
}
