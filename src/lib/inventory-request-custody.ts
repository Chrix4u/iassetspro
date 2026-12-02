import { locationAvailable,recordLocationMovement } from '@/lib/inventory-location-movement';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import type { SessionData } from '@/lib/auth';
import type { PlantScopeResult } from '@/lib/plant-scope';
import { canReadRequest,validateRequestWrite,requestInclude } from '@/lib/inventory-request-integrity';
import { registeredInventoryLocation } from '@/lib/inventory-location-ownership';
import { reject } from '@/lib/inventory-relocation';

type Action='reserve'|'issue'|'release';
export function parseCustody(body:unknown){
  if(!body||typeof body!=='object')return reject(400,'Custody details required');
  const b=body as Record<string,unknown>;
  if(b.action!=='reserve'&&b.action!=='issue'&&b.action!=='release')return reject(400,'Choose reserve, issue or release');
  if(typeof b.expectedVersion!=='number'||!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion<0||b.expectedVersion>=2147483647)return reject(400,'Refresh the request revision');
  if(b.confirmed!==true)return reject(400,'Confirm physical reservation, handover or return to available stock');
  const notes=typeof b.notes==='string'?b.notes.trim().slice(0,2000):'';
  if(b.action==='release'&&!notes)return reject(400,'Reason for releasing the remaining reservation is required');
  let lineId:string|null=null,quantity:number|null=null;
  if(b.action==='issue'){
    if(typeof b.lineId!=='string'||!b.lineId||typeof b.quantity!=='number'||!Number.isFinite(b.quantity)||b.quantity<=0)return reject(400,'Select a line and enter a positive issue quantity');
    lineId=b.lineId;quantity=b.quantity;
  }
  const locations:Record<string,string>=Object.create(null);
  if(b.locations!==undefined){
    if(b.action!=='reserve'||!b.locations||typeof b.locations!=='object'||Array.isArray(b.locations)||Object.keys(b.locations).length>100)return reject(400,'Invalid reservation locations');
    for(const [key,value] of Object.entries(b.locations)) {
      if(typeof value!=='string'||!value.trim()||key.length>200)return reject(400,'Invalid reservation location');
      locations[key]=value;
    }
  }
  return {action:b.action as Action,expectedVersion:b.expectedVersion,lineId,quantity,notes,locations};
}
type Item={id:string;plantId:string;locationId:string|null;unitOfMeasure:string;currentStock:number;isActive:boolean;updatedAt:Date};
async function moveAvailable(tx:Prisma.TransactionClient,item:Item,locationId:string,delta:number,requestId:string,actorId:string,action:'reserve'|'release',notes:string){
  const before=await locationAvailable(tx,item,locationId);
  const after=before+delta;
  if(after<0)return reject(409,'Insufficient available stock at the selected reservation location');
  await recordLocationMovement(tx,item,{locationId,before,after,type:'adjustment',actorId,reason:action==='reserve'?'Reserved for material requisition':'Unused material reservation released',referenceType:'inventory_request',referenceId:requestId,notes:notes||null});
}
export async function processRequestCustody(id:string,input:ReturnType<typeof parseCustody>,scope:PlantScopeResult,session:SessionData){
  return db.$transaction(async tx=>{
    const record=await tx.inventoryRequest.findUnique({where:{id},include:{items:{include:{item:true},orderBy:{itemId:'asc'}}}});
    if(!record||!canReadRequest(scope,record))return reject(404,'Request not found');
    const plantId=await validateRequestWrite(scope,session,record);
    if(record.custodyVersion!==input.expectedVersion)return reject(409,'Request changed; refresh before retrying');
    if(!['approved','partially_fulfilled'].includes(record.status))return reject(409,'Only approved or partially fulfilled requests can enter store custody');
    const ids=new Set(record.items.map(line=>line.itemId));
    if(ids.size!==record.items.length)return reject(409,'Duplicate legacy lines require reconciliation');
    if(Object.keys(input.locations).some(id=>!record.items.some(line=>line.id===id)))return reject(400,'Reservation location does not match a request line');
    const outstanding=record.items.filter(line=>line.quantityReserved>0);
    const changes:{lineId:string;itemId:string;locationId:string|null;quantity:number;action:Action}[]=[];
    let status=record.status;
    if(input.action==='reserve'){
      if(record.status!=='approved'||record.reservationStartedAt||record.items.some(line=>line.quantityReserved!==0||line.quantityReleased!==0||line.quantityFulfilled!==0))return reject(409,'Request has already entered custody or requires legacy reconciliation');
      for(const line of record.items){
        const item=line.item,qty=line.quantityRequested;
        if(!item.isActive||!item.locationId||!Number.isFinite(qty)||qty<=0)return reject(409,'Each item requires an active, confirmed location and a valid quantity');
        const locationId=input.locations[line.id]||item.locationId;
        await registeredInventoryLocation(tx,locationId,plantId);
        await moveAvailable(tx,item,locationId,-qty,id,session.userId,'reserve',input.notes);
        await tx.inventoryRequestItem.update({where:{id:line.id},data:{quantityReserved:qty,reservationLocationId:locationId,reservationUnit:item.unitOfMeasure}});
        changes.push({lineId:line.id,itemId:item.id,locationId,quantity:qty,action:'reserve'});
      }
    }else{
      if(!record.reservationStartedAt||!outstanding.length)return reject(409,'No outstanding reservation');
      const targets=input.action==='issue'?outstanding.filter(line=>line.id===input.lineId):outstanding;
      if(!targets.length)return reject(409,'Selected line has no outstanding reservation');
      for(const line of targets){
        const item=line.item,qty=input.action==='issue'?input.quantity!:line.quantityReserved;
        if(!item.isActive||!line.reservationLocationId||item.unitOfMeasure!==line.reservationUnit)return reject(409,'Reserved custody location or unit changed; reconcile before continuing');
        const locationId=line.reservationLocationId;
        await locationAvailable(tx,item,locationId);
        if(!Number.isFinite(qty)||qty<=0||qty>line.quantityReserved)return reject(400,'Quantity exceeds the outstanding reservation');
        if(input.action==='issue'){
          const remaining=qty===line.quantityReserved?0:line.quantityReserved-qty;
          const fulfilled=remaining===0?line.quantityRequested:line.quantityRequested-remaining;
          if(remaining>=line.quantityReserved||fulfilled<=line.quantityFulfilled||fulfilled>line.quantityRequested)return reject(400,'Issue quantity cannot be represented safely');
          // The available stock debit occurred at reservation; physical handover only reduces the outstanding hold.
          await tx.inventoryRequestItem.update({where:{id:line.id},data:{quantityReserved:remaining,quantityFulfilled:fulfilled}});
        }else{
          await moveAvailable(tx,item,locationId,qty,id,session.userId,'release',input.notes);
          await tx.inventoryRequestItem.update({where:{id:line.id},data:{quantityReserved:0,quantityReleased:qty}});
        }
        changes.push({lineId:line.id,itemId:item.id,locationId,quantity:qty,action:input.action});
      }
      const lines=await tx.inventoryRequestItem.findMany({where:{requestId:id}});
      status=input.action==='release'?'closed':lines.every(line=>line.quantityReserved===0&&line.quantityFulfilled===line.quantityRequested)?'fulfilled':'partially_fulfilled';
    }
    const claimed=await tx.inventoryRequest.updateMany({where:{id,plantId,status:record.status,custodyVersion:input.expectedVersion},data:{status,custodyVersion:{increment:1},...(input.action==='reserve'?{reservationStartedAt:new Date()}:{})}});
    if(claimed.count!==1)return reject(409,'Request custody changed concurrently');
    await tx.auditLog.create({data:{userId:session.userId,plantId,action:'inventory_request_'+input.action,entityType:'inventory_request',entityId:id,oldValues:JSON.stringify({status:record.status,custodyVersion:record.custodyVersion}),newValues:JSON.stringify({status,custodyVersion:record.custodyVersion+1,changes,notes:input.notes||null,confirmed:true,availableStockChanged:input.action!=='issue'})}});
    return tx.inventoryRequest.findUniqueOrThrow({where:{id},include:requestInclude});
  },{isolationLevel:'Serializable'});
}
