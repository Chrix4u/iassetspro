import {NextRequest,NextResponse} from 'next/server';
import {authorizeSystemBackup,OPERATOR_RECOVERY_REQUIRED} from '@/lib/system-backup-access';

const TABLE_ORDER = [
  'companyProfile',
  'plants',
  'departments',
  'roles',
  'permissions',
  'rolePermissions',
  'systemModules',
  'companyModules',
  'statusTransitions',
  'users',
  'userRoles',
  'userPermissions',
  'userPlants',
  'userSkills',
  'assetCategories',
  'assets',
  'inventoryLocations',
  'suppliers',
  'inventoryItems',
  'maintenanceRequests',
  'maintenanceRequestComments',
  'workOrders',
  'workOrderTeamMembers',
  'workOrderTimeLogs',
  'workOrderMaterials',
  'workOrderComments',
  'workOrderStatusHistory',
  'pmTemplates',
  'pmTemplateTasks',
  'pmSchedules',
  'workPackages',
  'notifications',
  'auditLogs',
];
const allowedTables=new Set(TABLE_ORDER);
const MAX_BYTES=25*1024*1024;
const MAX_ROWS=100000;
const headers={'Cache-Control':'private, no-store','X-Restore-Mode':'preview-only'};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fail=(error:string,status:number)=>NextResponse.json({success:false,error},{status,headers});

// Historical JSON exports omit important tables, authentication and file
// evidence. A partial upsert cannot safely reconstruct the database.
export async function POST(request:NextRequest){
  try{
    const access=await authorizeSystemBackup(request);
    if(!access.ok)return access.response;
    const size=Number(request.headers.get('content-length')||0);
    if(size>MAX_BYTES+65536)return fail('JSON preview is limited to 25 MiB',413);
    const form=await request.formData();
    if(form.get('confirm')==='true')return fail(OPERATOR_RECOVERY_REQUIRED,409);
    const file=form.get('file');
    if(!file||typeof file==='string')return fail('Select a JSON export file',400);
    if(file.size<=0||file.size>MAX_BYTES)return fail('JSON preview is limited to nonempty files up to 25 MiB',413);
    let payload:unknown;
    try{payload=JSON.parse(await file.text());}catch{return fail('Invalid JSON export',400);}
    if(!record(payload)||payload.format!=='iassetspro-backup'||typeof payload.version!=='string'||
      !/^[23]\.[0-9]+\.[0-9]+$/.test(payload.version)||typeof payload.exportedAt!=='string'||
      !Number.isFinite(Date.parse(payload.exportedAt))||!record(payload.tables))
      return fail('Invalid or unsupported iAssetsPro export metadata',400);
    const tables:Record<string,{count:number;conflicts:null}>={};
    let records=0,ignoredTables=0;
    for(const [name,rows] of Object.entries(payload.tables)){
      if(!Array.isArray(rows)||rows.some(row=>!record(row)))return fail('Every exported table must contain an array of record objects',400);
      records+=rows.length;
      if(records>MAX_ROWS)return fail('JSON preview is limited to 100,000 records',413);
      if(allowedTables.has(name))tables[name]={count:rows.length,conflicts:null};
      else ignoredTables++;
    }
    const source=record(payload.systemInfo)?payload.systemInfo:{};
    const systemInfo:Record<string,string|number>={};
    for(const name of ['companyName','plantCount','userCount','assetCount','workOrderCount']){
      const value=source[name];
      if(typeof value==='string')systemInfo[name]=value.slice(0,200);
      else if(typeof value==='number'&&Number.isFinite(value))systemInfo[name]=value;
    }
    const data={preview:true,restoreSupported:false,coverage:'partial_logical_export',
      warning:OPERATOR_RECOVERY_REQUIRED,backup:{format:payload.format,version:payload.version,exportedAt:payload.exportedAt,systemInfo},
      tables,totals:{records,conflicts:null,ignoredTables}};
    return NextResponse.json({success:true,data},{headers});
  }catch{return fail('Could not inspect the JSON export; no operational data was changed',400);}
}
