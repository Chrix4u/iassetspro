import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth';
import { getPlantScope } from '@/lib/plant-scope';
import { canReadInventoryLocations, inventoryLocationWhere } from '@/lib/inventory-location-ownership';
import { openInventoryReservations } from '@/lib/inventory-reservation-guards';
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
      const [items,itemCount,events,eventCount,mismatchCount]=await Promise.all([
        tx.inventoryItem.findMany({where,orderBy:[{itemCode:'asc'},{id:'asc'}],skip:(itemPage-1)*pageSize,take:pageSize,select:{id:true,itemCode:true,name:true,currentStock:true,unitOfMeasure:true,isActive:true,stockAllocations:{select:{plantId:true,locationId:true,availableQty:true,unitOfMeasure:true,isActive:true}}}}),
        tx.inventoryItem.count({where}),
        tx.inventoryBalanceEvent.findMany({where,orderBy:{id:'desc'},skip:(eventPage-1)*pageSize,take:pageSize}),
        tx.inventoryBalanceEvent.count({where}),
        tx.inventoryItem.count({where:{locationId:id,plantId:{not:location.plantId}}})
      ]);
      const balances=await Promise.all(items.map(async item=>{
        const held=await openInventoryReservations(tx,item.id);
        const {stockAllocations,...record}=item;
        const allocation=stockAllocations[0];
        const allocationValid=stockAllocations.length===1&&allocation.plantId===location.plantId&&allocation.locationId===id&&allocation.availableQty===item.currentStock&&allocation.unitOfMeasure===item.unitOfMeasure&&allocation.isActive===item.isActive;
        return {...record,allocationValid,reservedQuantity:held.general+held.repair,quantityValid:allocationValid&&Number.isFinite(item.currentStock)&&item.currentStock>=0&&Number.isFinite(held.general+held.repair)&&held.general+held.repair>=0};
      }));
      return {location,items:balances,events,itemCount,eventCount,itemPage,eventPage,pageSize,reconciliationRequired:mismatchCount>0||!location.isActive||balances.some(item=>!item.allocationValid),mode:'single_location_book_balance',physicalCountVerified:false};
    },{isolationLevel:'RepeatableRead'});
    return NextResponse.json({success:true,data});
  }catch(error){const {status,message}=relocationError(error);return NextResponse.json({success:false,error:status===500?'Could not load location balance journal':message},{status});}
}
