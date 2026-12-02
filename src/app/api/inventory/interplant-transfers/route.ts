import { NextRequest,NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession,hasAnyPermission,hasPermission,isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { createInterplant,interplantScope,parseInterplantRequest } from '@/lib/inventory-interplant-transfer';
import { reject,relocationError } from '@/lib/inventory-relocation';
function fail(error:unknown){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
export async function GET(request:NextRequest){
 try{
 const session=getSession(request);if(!session)return reject(401,'Not authenticated');
 if(!isAdmin(session)&&!hasAnyPermission(session,['inventory_transfers.view','inventory_transfers.create','inventory_transfers.update','inventory_transfers.approve']))return reject(403,'Transfer permission required');
 const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
 if(scope.isScoped)return reject(403,'Select All Plants to view transfers involving both plants');
 const page=Number(request.nextUrl.searchParams.get('page')||'1');
 if(!Number.isSafeInteger(page)||page<1||page>100000)return reject(400,'Invalid page');
 const where=interplantScope(scope),pageSize=25;
 const [data,total,transit]=await db.$transaction([db.inventoryInterplantTransfer.findMany({where,skip:(page-1)*pageSize,take:pageSize,orderBy:[{createdAt:'desc'},{id:'asc'}]}),db.inventoryInterplantTransfer.count({where}),db.inventoryInterplantTransfer.aggregate({where:{AND:[where,{status:'in_transit'}]},_count:true,_sum:{remainingValue:true}})],{isolationLevel:'RepeatableRead'});
 return NextResponse.json({success:true,data,total,page,pageSize,inTransit:{shipments:transit._count,bookValue:transit._sum.remainingValue??0}});
 }catch(error){return fail(error);}
}
export async function POST(request:NextRequest){
 try{
 const session=getSession(request);if(!session)return reject(401,'Not authenticated');
 if(!isAdmin(session)&&!hasPermission(session,'inventory_transfers.create'))return reject(403,'Transfer creation permission required');
 const scope=await getPlantScope(request,session);if(scope.denyAccess)return reject(403,'Access denied');
 const data=await createInterplant(scope,session,parseInterplantRequest(await request.json().catch(()=>null)));
 return NextResponse.json({success:true,data},{status:201});
 }catch(error){return fail(error);}
}
