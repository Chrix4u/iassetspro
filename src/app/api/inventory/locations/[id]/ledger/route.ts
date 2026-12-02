import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canReadInventoryLocations, inventoryLocationWhere } from '@/lib/inventory-location-ownership';
import { reject, relocationError } from '@/lib/inventory-relocation';

function pageParam(value:string|null){
  const n=value===null?1:Number(value);
  if(!Number.isSafeInteger(n)||n<1||n>100000)return reject(400,'Invalid page');
  return n;
}
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    const session=getSession(request);
    if(!session)return reject(401,'Not authenticated');
    if(!canReadInventoryLocations(session))return reject(403,'Insufficient permissions');
    const scope=await getPlantScope(request,session);
    if(scope.denyAccess)return reject(403,'Access denied');
    const {id}=await params;
    const itemPage=pageParam(request.nextUrl.searchParams.get('itemPage'));
    const eventPage=pageParam(request.nextUrl.searchParams.get('eventPage'));
    const pageSize=25;
    const data=await db.$transaction(async tx=>{
      const location=await tx.inventoryLocation.findFirst({where:{AND:[{id},inventoryLocationWhere(scope)]},select:{id:true,code:true,name:true,plantId:true,isActive:true,plant:{select:{name:true,code:true}}}});
      if(!location)return reject(404,'Location not found in selected plant');
      if(!location.plantId)return reject(409,'Confirm physical plant ownership before opening the location ledger');
      const where={locationId:id,plantId:location.plantId};
      const [rows,itemCount,events,eventCount,mismatchCount]=await Promise.all([
        tx.inventoryStockAllocation.findMany({where,orderBy:[{item:{itemCode:'asc'}},{id:'asc'}],skip:(itemPage-1)*pageSize,take:pageSize,include:{item:{select:{id:true,itemCode:true,name:true,currentStock:true,locationId:true,plantId:true,unitOfMeasure:true,isActive:true,stockAllocations:true}}}}),
        tx.inventoryStockAllocation.count({where}),
        tx.inventoryBalanceEvent.findMany({where,orderBy:{id:'desc'},skip:(eventPage-1)*pageSize,take:pageSize}),
        tx.inventoryBalanceEvent.count({where}),
        tx.inventoryStockAllocation.count({where:{locationId:id,plantId:{not:location.plantId}}})
      ]);
      const balances=await Promise.all(rows.map(async row=>{
        const item=row.item,primary=item.locationId===id;
        const repairHeld=await tx.repairMaterialRequest.aggregate({where:{itemId:item.id,stockReserved:true,status:{in:['storekeeper_approved','store_approved','picking']},OR:[{stockLocationId:id},...(primary?[{stockLocationId:null}]:[])]},_sum:{quantityApproved:true}});
        const locationHeld=await tx.inventoryRequestItem.aggregate({where:{itemId:item.id,reservationLocationId:id,quantityReserved:{gt:0}},_sum:{quantityReserved:true}});
        const reserved=(locationHeld._sum.quantityReserved??0)+(repairHeld._sum.quantityApproved??0);
        const valid=item.plantId===location.plantId&&item.stockAllocations.filter(a=>a.locationId===item.locationId).length===1&&item.stockAllocations.every(a=>a.plantId===item.plantId&&a.unitOfMeasure===item.unitOfMeasure&&a.isActive===item.isActive&&Number.isFinite(a.availableQty)&&a.availableQty>=0)&&Number.isFinite(item.currentStock)&&Math.abs(item.stockAllocations.reduce((sum,a)=>sum+a.availableQty,0)-item.currentStock)<=1e-9;
        const transferHold=await tx.inventoryTransfer.aggregate({where:{itemId:item.id,fromLocationId:id,status:'in_transit',allocationMode:'allocated'},_sum:{quantity:true}});
        const interplantHeld=await tx.inventoryInterplantTransfer.aggregate({where:{sourceItemId:item.id,sourceLocationId:id,status:'approved'},_sum:{quantity:true}});
        const interplantTransit=await tx.inventoryInterplantTransfer.aggregate({where:{sourceItemId:item.id,sourceLocationId:id,status:'in_transit'},_sum:{quantity:true,receivedQuantity:true,returnedQuantity:true,writtenOffQuantity:true}});
        return {id:item.id,itemCode:item.itemCode,name:item.name,currentStock:row.availableQty,totalAvailable:item.currentStock,unitOfMeasure:item.unitOfMeasure,isActive:item.isActive,primary,allocationValid:valid,reservedQuantity:reserved,transferHeldQuantity:(transferHold._sum.quantity??0)+(interplantHeld._sum.quantity??0),inTransitQuantity:(interplantTransit._sum.quantity??0)-(interplantTransit._sum.receivedQuantity??0)-(interplantTransit._sum.returnedQuantity??0)-(interplantTransit._sum.writtenOffQuantity??0),quantityValid:valid&&Number.isFinite(reserved)&&reserved>=0};
      }));
      return {location,items:balances,events,itemCount,eventCount,itemPage,eventPage,pageSize,reconciliationRequired:mismatchCount>0||!location.isActive||balances.some(item=>!item.allocationValid),mode:'location_allocations',physicalCountVerified:false};
    },{isolationLevel:'RepeatableRead'});
    return NextResponse.json({success:true,data});
  }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not load location balance journal':message},{status});}
}
