import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, hasAnyPermission, isAdmin } from '@/lib/auth';
import { authorizeWorkOrderPlant } from '@/lib/plant-auth-helpers';
import { canManageWorkOrder } from '@/services/workOrderAccess.service';
import { buildAuditData } from '@/lib/audit-helpers';
const reply = (status: number, error: string) => NextResponse.json({ success:false,error },{status});
export async function POST(request: NextRequest, {params}:{params:Promise<{id:string}>}) {
  try {
    const session=getSession(request);
    if(!session)return reply(401,'Not authenticated');
    const {id}=await params;
    const auth=await authorizeWorkOrderPlant(request,session,id);
    if(!auth.ok)return auth.response;
    if(!hasAnyPermission(session,['work_orders.start','work_orders.update','downtime.manage'])&&!isAdmin(session))return reply(403,'Insufficient permissions');
    const wo=await db.workOrder.findUnique({where:{id},include:{teamMembers:{select:{userId:true,role:true}},maintenanceRequest:{select:{requestedBy:true}}}});
    if(!wo)return reply(404,'Work order not found');
    if(wo.isLocked||!['in_progress','waiting_parts','waiting_tools','waiting_shutdown','waiting_permit','on_hold','pending_handover'].includes(wo.status))return reply(409,'Restoration must be confirmed during an active repair');
    if(wo.assignedTo!==session.userId&&wo.teamLeaderId!==session.userId&&!wo.teamMembers.some(m=>m.userId===session.userId)&&!canManageWorkOrder(session,wo))return reply(403,'Only assigned repair staff or accountable management may confirm restoration');
    if(!wo.outageEventId)return reply(409,'No confirmed machine outage is linked to this work order');
    const now=new Date();
    const changed=await db.$transaction(async tx=>{
      const count=await tx.machineOutageEvent.updateMany({where:{id:wo.outageEventId!,assetId:wo.assetId??'',plantId:wo.plantId??'',status:'open',restoredAt:null,occurredAt:{lte:now}},data:{restoredAt:now,status:'restored_pending_acceptance',provisional:false,updatedById:session.userId}});
      if(count.count!==1)return false;
      await tx.auditLog.create({data:buildAuditData('update','work_order',id,session.userId,{machineRestored:false},{machineRestored:true,outageEventId:wo.outageEventId,restoredAt:now.toISOString()})});
      return true;
    });
    if(!changed)return reply(409,'Outage is already restored or no longer eligible');
    return NextResponse.json({success:true,data:{restoredAt:now,outageEventId:wo.outageEventId}});
  }catch{return reply(500,'Machine restoration could not be confirmed');}
}
