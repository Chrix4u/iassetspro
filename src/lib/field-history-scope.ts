import { db } from '@/lib/db';
import { hasPermission, isAdmin, type SessionData } from '@/lib/auth';
import { getUnavailableOperationalModules } from '@/lib/module-access.server';
import { getPlantScope } from '@/lib/plant-scope';
import { buildMobileHistoryScope } from '@/lib/mobile-history-scope';
import type { NextRequest } from 'next/server';

export async function getFieldHistoryScope(request:NextRequest,session:SessionData){
  const admin=isAdmin(session);
  if(!admin&&!hasPermission(session,'assets.view'))return null;
  const scope=await getPlantScope(request,session);
  if(scope.denyAccess)return null;
  const unavailable=await getUnavailableOperationalModules(['assets','work_orders','pm_schedules','predictive']);
  if(unavailable.includes('assets'))return null;
  const allOrders=admin||hasPermission(session,'work_orders.view')||hasPermission(session,'work_orders.view_all');
  const ownOrders=!admin&&(!allOrders||session.roles.includes('maintenance_technician'));
  const orders=(allOrders||hasPermission(session,'work_orders.view_own'))&&!unavailable.includes('work_orders');
  const team=orders&&ownOrders?await db.workOrderTeamMember.findMany({where:{userId:session.userId},select:{workOrderId:true}}):[];
  const history=buildMobileHistoryScope(scope,session.userId,{assets:true,orders,ownOrders},unavailable,team.map(t=>t.workOrderId));
  return {assets:history.assets,orders:orders?history.orders:undefined};
}
