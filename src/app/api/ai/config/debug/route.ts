import {NextRequest,NextResponse} from 'next/server';
import {getSession,isAdmin,hasPermission} from '@/lib/auth';
import {db} from '@/lib/db';
export async function GET(request:NextRequest){
 const session=getSession(request);
 if(!session)return NextResponse.json({success:false,error:'Not authenticated'},{status:401});
 if(!isAdmin(session)&&!hasPermission(session,'system_settings.update'))return NextResponse.json({success:false,error:'Settings access required'},{status:403});
 const active=await db.aiConfig.findFirst({where:{isActive:true},select:{provider:true,llmModel:true,imageModel:true,llmApiKey:true,imageApiKey:true,meshyApiKey:true}});
 const configured=(key:string|undefined)=>!!key&&!key.startsWith('****');
 return NextResponse.json({success:true,configSource:'database',activeConfig:active?{provider:active.provider,llmModel:active.llmModel,imageModel:active.imageModel,hasLlmKey:configured(active.llmApiKey),hasImageKey:configured(active.imageApiKey),hasMeshyKey:configured(active.meshyApiKey)}:null},{headers:{'Cache-Control':'private, no-store'}});
}
