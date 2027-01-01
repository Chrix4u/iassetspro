import { NextRequest, NextResponse } from 'next/server';
import { getSession, hasPermission, isAdmin } from '@/lib/auth';
import { parseModuleRenewalRequest } from '@/lib/module-renewal-request';
import { listModuleRenewals, submitModuleRenewal, cancelModuleRenewal, RenewalConflict } from '@/lib/module-renewal-store';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status,headers});
function authorize(request:NextRequest){
  const session=getSession(request);
  if(!session)return fail('Not authenticated',401);
  if(!isAdmin(session)&&!hasPermission(session,'modules.manage'))return fail('Module management authority required',403);
  if(process.env.IASSETSPRO_MODULE_RENEWALS_ENABLED!=='true')return fail('Renewal requests are not yet available on this installation',503);
  return session;
}
export async function GET(request:NextRequest){
  const actor=authorize(request);
  if(actor instanceof NextResponse)return actor;
  try{return NextResponse.json({success:true,data:await listModuleRenewals()},{headers});}
  catch(error){return error instanceof RenewalConflict?fail(error.message,409):fail('Renewal history unavailable',503);}
}
export async function POST(request:NextRequest){
  const actor=authorize(request);
  if(actor instanceof NextResponse)return actor;
  let intent;
  try{
    // Small bounded intent. Never accept price, customer identity, payment or grant state.
    const raw=await request.text();
    if(raw.length>24000)return fail('Renewal request too large',413);
    intent=parseModuleRenewalRequest(JSON.parse(raw));
  }catch{return fail('Select eligible modules and a renewal term of 1–12 months',400);}
  try{return NextResponse.json({success:true,data:await submitModuleRenewal(actor.userId,intent)},{headers});}
  catch(error){return error instanceof RenewalConflict?fail(error.message,409):fail('Renewal request could not be confirmed. Retry using the same request ID.',503);}
}

export async function PATCH(request:NextRequest){
 const actor=authorize(request);
 if(actor instanceof NextResponse)return actor;
 let id:string;
 try{
  const raw=await request.text();
  if(raw.length>512)return fail('Renewal action too large',413);
  const data=JSON.parse(raw);
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).sort().join(',')!=='action,requestId'||data.action!=='cancel'||typeof data.requestId!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(data.requestId))return fail('Exact pending request reference required',400);
  id=data.requestId;
 }catch{return fail('Exact pending request reference required',400);}
 try{return NextResponse.json({success:true,data:await cancelModuleRenewal(actor.userId,id)},{headers});}
 catch(error){return error instanceof RenewalConflict?fail(error.message,409):fail('Cancellation could not be confirmed. Refresh before retrying.',503);}
}
