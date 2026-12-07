import { NextRequest, NextResponse } from 'next/server';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { getPlantScope } from '@/lib/plant-scope';
import { getUnavailableOperationalModules } from '@/lib/module-access.server';
import { buildMobileHistoryScope } from '@/lib/mobile-history-scope';
import { AiCopilotService } from '@/services/aiCopilot.service';

const failure=(status:number,error:string)=>NextResponse.json({success:false,error},{status});
const bounded=(value:unknown,max:number):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
export async function POST(request: NextRequest) {
  try {
    const session=getSession(request);
    if(!session)return failure(401,'Not authenticated');
    const admin=isAdmin(session);
    if(!admin&&!hasPermission(session,'assets.view'))return failure(403,'Forbidden');
    let body:unknown;
    try{body=await request.json();}catch{return failure(400,'Invalid request');}
    if(!body||typeof body!=='object'||Array.isArray(body))return failure(400,'Invalid request');
    const {query,context} = body as Record<string,unknown>;
    if(!bounded(query,2000))return failure(400,'Query must contain 1–2000 characters');
    if(context!==undefined&&(!context||typeof context!=='object'||Array.isArray(context)))return failure(400,'Invalid context');
    const input=(context??{}) as Record<string,unknown>;
    for(const key of ['assetId','workOrderId','failureMode','equipmentType'])if(input[key]!==undefined&&!bounded(input[key],key.endsWith('Id')?128:200))return failure(400,'Invalid context');
    const scope=await getPlantScope(request,session);
    const unavailable=await getUnavailableOperationalModules(['assets','work_orders','pm_schedules','predictive']);
    if(scope.denyAccess||unavailable.includes('assets'))return failure(403,'Forbidden');
    const allOrders=admin||hasPermission(session,'work_orders.view')||hasPermission(session,'work_orders.view_all');
    const ownOrders=!admin&&(!allOrders||session.roles.includes('maintenance_technician'));
    const orders=allOrders||hasPermission(session,'work_orders.view_own');
    const team=input.workOrderId&&orders&&ownOrders&&!unavailable.includes('work_orders')?await db.workOrderTeamMember.findMany({where:{userId:session.userId},select:{workOrderId:true}}):[];
    const history=buildMobileHistoryScope(scope,session.userId,{assets:true,orders,ownOrders},unavailable,team.map(t=>t.workOrderId));
    const asset=typeof input.assetId==='string'?await db.asset.findFirst({where:{AND:[history.assets,{id:input.assetId}]},select:{id:true,name:true,assetTag:true,condition:true,criticality:true}}):null;
    if(input.assetId&&!asset)return failure(404,'Context not found');
    const workOrder=typeof input.workOrderId==='string'?await db.workOrder.findFirst({where:{AND:[history.orders,{id:input.workOrderId}]},select:{id:true,assetId:true}}):null;
    if(input.workOrderId&&(!workOrder||(asset&&workOrder.assetId!==asset.id)))return failure(404,'Context not found');
    const response=await AiCopilotService.troubleshoot({failureMode:typeof input.failureMode==='string'?input.failureMode:undefined,equipmentType:typeof input.equipmentType==='string'?input.equipmentType:undefined},query,{asset:asset??undefined,workOrderId:workOrder?.id});
    return NextResponse.json({success:true,data:response},{headers:{'Cache-Control':'no-store'}});
  } catch {
    return failure(500,'Troubleshooting unavailable');
  }
}
