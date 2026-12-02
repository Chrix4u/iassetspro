import { NextRequest,NextResponse } from 'next/server';
import { getSession,hasPermission,isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { actInterplant } from '@/lib/inventory-interplant-transfer';
import { reject,relocationError } from '@/lib/inventory-relocation';
export async function PUT(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
 const session=getSession(request);if(!session)return reject(401,'Not authenticated');
 const body=await request.json().catch(()=>null);
 if(!body||!['approve','dispatch','receive','cancel','report','recover'].includes(body.action))return reject(400,'Invalid transfer action');
 if(!isAdmin(session)&&!hasPermission(session,['approve','recover'].includes(body.action)?'inventory_transfers.approve':'inventory_transfers.update'))return reject(403,'Transfer action permission required');
 const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
 const {id}=await params,data=await actInterplant(scope,session,id,body);
 return NextResponse.json({success:true,data});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
}

export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
 const session=getSession(request);if(!session)return reject(401,'Not authenticated');
 if(!isAdmin(session)&&!['inventory_transfers.view','inventory_transfers.create','inventory_transfers.update','inventory_transfers.approve'].some(p=>hasPermission(session,p)))return reject(403,'Transfer permission required');
 const scope=await getPlantScope(request,session);if(scope.denyAccess||scope.isScoped)return reject(403,'Select All Plants');
 const {id}=await params;
 const {db}=await import('@/lib/db');
 const {interplantScope}=await import('@/lib/inventory-interplant-transfer');
 const page=Number(request.nextUrl.searchParams.get('page')||'1');
 if(!Number.isSafeInteger(page)||page<1||page>100000)return reject(400,'Invalid page');
 const data=await db.$transaction(async tx=>{
 const row=await tx.inventoryInterplantTransfer.findFirst({where:{AND:[{id},interplantScope(scope)]}});
 if(!row)return reject(404,'Transfer not found');
 const where={transferId:id},pageSize=25;
 const events=await tx.inventoryTransitEvent.findMany({where,orderBy:{sequence:'desc'},skip:(page-1)*pageSize,take:pageSize});
 return {transfer:row,events,total:await tx.inventoryTransitEvent.count({where}),lossRequests:await tx.inventoryTransitLossRequest.findMany({where,orderBy:{requestedAt:'desc'},take:25}),page,pageSize};
 },{isolationLevel:'RepeatableRead'});
 return NextResponse.json({success:true,data});
 }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
}
