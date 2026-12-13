import {NextRequest,NextResponse} from 'next/server';
import {db} from '@/lib/db';
import {getSession,hasPermission,isAdmin} from '@/lib/auth';
import {getPlantScope,canAccessPlantStrict,getPlantFilterWhere} from '@/lib/plant-scope';
import {parseRepairMachineInput} from '@/lib/repair-machine-input';
import {getUnavailableOperationalModules} from '@/lib/module-access.server';
import type {Prisma} from '@prisma/client';

const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status});
const selection={id:true,name:true,assetTag:true,plantId:true,location:true,status:true,criticality:true,plant:{select:{name:true}}} as const;
const required=['repairs','maintenance_requests','work_orders'];
export async function GET(request:NextRequest){
 try{
  const session=getSession(request);if(!session)return fail('Not authenticated',401);
  if(!isAdmin(session)&&!['maintenance_requests.create','maintenance_requests.view','maintenance_requests.view_own','maintenance_requests.view_all','work_orders.create','work_orders.view','work_orders.view_own','work_orders.view_all'].some(p=>hasPermission(session,p)))return fail('Insufficient permissions',403);
  if((await getUnavailableOperationalModules(required)).length)return fail('Repairs module unavailable',403);
  const scope=await getPlantScope(request,session);if(scope.denyAccess)return fail('Access denied',403);
  const q=request.nextUrl.searchParams.get('search')?.trim()||'',id=request.nextUrl.searchParams.get('id');
  if(q.length>160||id&&id.length>128)return fail('Invalid machine search',400);
  const where:Prisma.AssetWhereInput={...getPlantFilterWhere(scope),parentId:null,isActive:true,status:{notIn:['disposed','decommissioned']},...(id?{id}:q?{OR:[{name:{contains:q,mode:'insensitive'}},{assetTag:{contains:q,mode:'insensitive'}}]}:{})};
  const data=await db.asset.findMany({where,select:selection,orderBy:[{name:'asc'},{assetTag:'asc'}],take:100});
  return NextResponse.json({success:true,data},{headers:{'Cache-Control':'private, no-store'}});
 }catch{return fail('Unable to load repair machines',500);}
}
export async function POST(request:NextRequest){
 try{
  const session=getSession(request);if(!session)return fail('Not authenticated',401);
  if(!isAdmin(session))return fail('Machine registration requires a company administrator',403);
  if((await getUnavailableOperationalModules(required)).length)return fail('Repairs module unavailable',403);
  let input;try{input=parseRepairMachineInput(await request.json());}catch(e){return fail(e instanceof Error?e.message:'Invalid machine details',400);}
  const scope=await getPlantScope(request,session);if(!canAccessPlantStrict(scope,input.plantId))return fail('Access denied',403);
  const plant=await db.plant.findFirst({where:{id:input.plantId,isActive:true},select:{id:true}});if(!plant)return fail('Active plant required',400);
  const machine=await db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(482030917)`;
   if(await tx.asset.findFirst({where:{assetTag:{equals:input.assetTag,mode:'insensitive'}},select:{id:true}}))return null;
   const category=await tx.assetCategory.upsert({where:{code:'REPAIRS_MACHINE'},update:{},create:{code:'REPAIRS_MACHINE',name:'Repair machines',description:'Basic machine identities registered in Repairs'}});
   if(!category.isActive||category.parentId)throw new Error('Repair machine category unavailable');
   const created=await tx.asset.create({data:{...input,categoryId:category.id,createdById:session.userId,specification:'{}',acquisitionCondition:'unknown',condition:'unknown',status:'operational'},select:selection});
   await tx.auditLog.create({data:{userId:session.userId,action:'create',entityType:'asset',entityId:created.id,newValues:JSON.stringify({...input,source:'repairs-machine-register'})}});
   return created;
  });
  if(!machine)return fail('Machine code already exists',409);
  return NextResponse.json({success:true,data:machine},{status:201,headers:{'Cache-Control':'private, no-store'}});
 }catch(e){if(e&&typeof e==='object'&&'code' in e&&e.code==='P2002')return fail('Machine code already exists',409);return fail('Unable to register machine',500);}
}
