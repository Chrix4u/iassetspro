import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession, hasAnyPermission, hasPermission, isAdmin } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canWriteInventoryPlant } from '@/lib/inventory-plant-ownership';
import { parseRelocation, reject, relocationError, validateRelocation,validateAllocatedTransfer } from '@/lib/inventory-relocation';
const includeTransfer={item:{select:{id:true,name:true,itemCode:true}},fromLocation:{select:{id:true,name:true,code:true}},toLocation:{select:{id:true,name:true,code:true}},requestedBy:{select:{id:true,fullName:true}},approvedBy:{select:{id:true,fullName:true}}} as const;
function failure(error:unknown){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:message},{status});}
export async function GET(request:NextRequest){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!isAdmin(session)&&!hasAnyPermission(session,['inventory_transfers.view','inventory_transfers.create','inventory_transfers.update','inventory_transfers.approve']))return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
    const scoped:Prisma.InventoryTransferWhereInput=scope.isSystemWide?{}:{item:{is:{plantId:scope.isScoped&&scope.plantId?scope.plantId:{in:scope.accessiblePlantIds}}}};
    const where:Prisma.InventoryTransferWhereInput={...scoped};
    const search=request.nextUrl.searchParams.get('search'),status=request.nextUrl.searchParams.get('status');
    if(status&&status!=='all')where.status=status;
    if(search)where.OR=[{transferNumber:{contains:search}},{item:{is:{name:{contains:search}}}}];
    const [transfers,total,pending,inTransit,completed,cancelled]=await Promise.all([
      db.inventoryTransfer.findMany({where,include:includeTransfer,orderBy:{createdAt:'desc'}}),
      db.inventoryTransfer.count({where:scoped}),db.inventoryTransfer.count({where:{...scoped,status:'pending'}}),
      db.inventoryTransfer.count({where:{...scoped,status:'in_transit'}}),db.inventoryTransfer.count({where:{...scoped,status:'completed'}}),db.inventoryTransfer.count({where:{...scoped,status:'cancelled'}})
    ]);
    return NextResponse.json({success:true,data:transfers,kpis:{total,pending,inTransit,completed,cancelled}});
  }catch(error){return failure(error);}
}
export async function POST(request:NextRequest){
  try{
    const session=getSession(request);
    if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
    if(!isAdmin(session)&&!hasPermission(session,'inventory_transfers.create'))return NextResponse.json({success:false,error:'Insufficient permissions'},{status:403});
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return NextResponse.json({success:false,error:'Access denied'},{status:403});
    const body=await request.json().catch(()=>null),input=parseRelocation(body);
    if(body.allocationMode!==undefined&&!['whole','allocated'].includes(body.allocationMode))return reject(400,'Invalid allocation mode');
    const allocationMode=body.allocationMode==='allocated'?'allocated':'whole';
    const transfer=await db.$transaction(async tx=>{
      const item=await tx.inventoryItem.findUnique({where:{id:input.itemId}});
      if(!item)return reject(404,'Inventory item not found');
      if(!(await canWriteInventoryPlant(scope,session,item.plantId)))return reject(403,'Plant write access required');
      if(await tx.inventoryInterplantTransfer.findFirst({where:{status:{in:['approved','in_transit']},OR:[{sourceItemId:item.id},{destinationItemId:item.id}]},select:{id:true}}))return reject(409,'Complete or cancel the approved inter-plant transfer first');
      if(allocationMode==='allocated')await validateAllocatedTransfer(tx,item,input);else await validateRelocation(tx,item,input);
      if(await tx.inventoryTransfer.findFirst({where:{itemId:item.id,status:{in:['pending','in_transit']}}}))return reject(409,'An open transfer already exists for this item');
      const prefix='IT-'+new Date().toISOString().slice(0,7).replace('-','');
      // Preserve the existing monthly number format. Serializable isolation and
      // the unique constraint make concurrent numbering conflicts retryable.
      const numbers=await tx.inventoryTransfer.findMany({where:{transferNumber:{startsWith:prefix+'-'}},select:{transferNumber:true}});
      const last=numbers.reduce((max,row)=>{
        const suffix=row.transferNumber.slice(prefix.length+1);
        return /^\d+$/.test(suffix)&&Number.isSafeInteger(Number(suffix))?Math.max(max,Number(suffix)):max;
      },0);
      const transferNumber=prefix+'-'+String(last+1).padStart(4,'0');
      const result=await tx.inventoryTransfer.create({data:{...input,allocationMode,transferNumber,requestedById:session.userId,notes:typeof body.notes==='string'?body.notes.trim().slice(0,2000)||null:null},include:includeTransfer});
      await tx.auditLog.create({data:{userId:session.userId,plantId:item.plantId,action:'create',entityType:'inventory_transfer',entityId:result.id,newValues:JSON.stringify({...input,transferNumber,mode:allocationMode})}});
      return result;
    },{isolationLevel:'Serializable'});
    return NextResponse.json({success:true,data:transfer},{status:201});
  }catch(error){return failure(error);}
}
