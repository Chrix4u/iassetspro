import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';

const mocks=vi.hoisted(()=>({
  getSession:vi.fn(),hasPermission:vi.fn(),isAdmin:vi.fn(),
  cadRoot:vi.fn(),cadReady:vi.fn(),
  getPlantScope:vi.fn(),canAccessPlantStrict:vi.fn(),
  asset:vi.fn(),location:vi.fn(),component:vi.fn(),
  meters:vi.fn(),photos:vi.fn(),models:vi.fn(),pm:vi.fn(),schedules:vi.fn(),
  plans:vi.fn(),records:vi.fn(),componentPoints:vi.fn(),
}));

vi.mock('@/lib/auth',()=>({
  getSession:mocks.getSession,hasPermission:mocks.hasPermission,isAdmin:mocks.isAdmin,
}));
vi.mock('@/lib/plant-scope',()=>({
  getPlantScope:mocks.getPlantScope,canAccessPlantStrict:mocks.canAccessPlantStrict,
}));
vi.mock('@/lib/smart-anatomy/private-cad-storage',()=>({
  privateCadStorageRoot:mocks.cadRoot,assertPrivateCadStorageReady:mocks.cadReady,
}));
vi.mock('@/lib/db',()=>({db:{
  asset:{findUnique:mocks.asset},
  assetFunctionalLocationAssignment:{findMany:mocks.location},
  componentRegistry:{count:mocks.component},
  assetMeter:{findMany:mocks.meters},
  componentVisual:{findMany:mocks.photos},
  assetModel:{findMany:mocks.models},
  pmScheduleTask:{findMany:mocks.pm},
  pmSchedule:{findMany:mocks.schedules},
  productionShiftPlan:{count:mocks.plans},
  productionShiftRecord:{count:mocks.records},
  componentInspectionPoint:{findMany:mocks.componentPoints},
}}));

import {GET} from '@/app/api/assets/[id]/commissioning-readiness/route';

const machine='machine-a',request=()=>new NextRequest(
  'http://localhost/api/assets/'+machine+'/commissioning-readiness',
);
const params={params:Promise.resolve({id:machine})};
const component={id:'part-1',assetId:machine,componentType:'part',lifecycleStatus:'operational'};
const master={plantId:'plant-a',isActive:true};
const goodMeter={assetId:machine,componentId:null,name:'Runtime',unit:'hours',isActive:true,lastReadingAt:new Date('2026-01-01'),currentValue:0};
const calendar={basis:'calendar',pmType:'tbm',maintenanceMode:'tbm',pmTaskId:'task-1',pmTask:master,componentId:component.id,component,schedule:null,frequencyInterval:1,frequencyUnit:'days',nextDueDate:new Date('2026-11-09'),nextDueReading:null,meterName:null,assetMeter:null};
const usage={...calendar,basis:'meter',pmType:'ubm',maintenanceMode:'ubm',pmTaskId:'task-2',frequencyUnit:'hours',nextDueReading:100,meterName:'Runtime',assetMeter:goodMeter};


beforeEach(()=>{
  vi.resetAllMocks();
  mocks.getSession.mockReturnValue({userId:'plant-reader'});
  mocks.cadRoot.mockReturnValue('/private-test-cad');
  mocks.cadReady.mockResolvedValue(undefined);
  mocks.isAdmin.mockReturnValue(false);
  mocks.hasPermission.mockImplementation((_session:unknown,permission:string)=>
    permission==='assets.view');
  mocks.getPlantScope.mockResolvedValue({denyAccess:false,plantId:'plant-a'});
  mocks.canAccessPlantStrict.mockImplementation((_scope:unknown,plantId:string)=>plantId==='plant-a');
  mocks.asset.mockResolvedValue({
    id:machine,plantId:'plant-a',manufacturer:'OEM',model:'M-2026',
    serialNumber:'SN-100',
    specification:JSON.stringify({inspectionParameters:[{
      key:'rpm',name:'Shaft speed',inspectionType:'measurement',
      unit:'rpm',min:500,max:1500,reference:'OEM document',
    }]}),
  });
  mocks.location.mockResolvedValue([{hierarchySystemId:'primary',functionalLocation:{hierarchySystemId:'primary',hierarchyLevel:{hierarchySystemId:'primary'}}}]);
  mocks.component.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
  mocks.meters.mockResolvedValue([{
    meterType:'production',unit:'tonne',lastReadingAt:null,
  }]);
  mocks.photos.mockResolvedValue([
    {cameraData:JSON.stringify({viewpoint:'front'}),sourceProvider:'uploaded',
      imageUrl:'/private-component-photos/factory-photo-f4f9438d-5e92-499a-9abf-b66d6ba591ca.jpg'},
    {cameraData:JSON.stringify({viewpoint:'right'}),sourceProvider:'uploaded',
      imageUrl:'https://example.com/forged-upload.jpg'},
    {cameraData:JSON.stringify({viewpoint:'left'}),sourceProvider:'customer_supplied',
      imageUrl:'https://example.com/customer-reference.jpg'},
    {cameraData:JSON.stringify({viewpoint:'back'}),sourceProvider:'openai',
      imageUrl:'https://example.com/generated.jpg'},
  ]);
  mocks.models.mockResolvedValue([{isActive:false},{isActive:true}]);
  mocks.pm.mockResolvedValue([calendar,usage]);
  mocks.schedules.mockResolvedValue([]);
  mocks.plans.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
  mocks.records.mockResolvedValue(0);
  mocks.componentPoints.mockResolvedValue([{inspectionType:'visual',description:'OEM manual',normalRange:null,parameterKey:null}]);
});

describe('plant-scoped live machine commissioning readiness API',()=>{
  it('denies unauthenticated access before any asset or inventory read',async()=>{
    mocks.getSession.mockReturnValue(null);
    const response=await GET(request(),params);
    expect(response.status).toBe(401);
    expect(mocks.asset).not.toHaveBeenCalled();
  });
  it('requires asset view/update or engineering-management permissions',async()=>{
    mocks.hasPermission.mockReturnValue(false);
    const response=await GET(request(),params);
    expect(response.status).toBe(403);
    expect(mocks.asset).not.toHaveBeenCalled();
  });
  it('does not disclose cross-plant machine setup or CAD inventory',async()=>{
    mocks.asset.mockResolvedValueOnce({
      id:machine,plantId:'plant-b',manufacturer:'OEM',model:'PRIVATE',serialNumber:'SN',
      specification:'{}',
    });
    const response=await GET(request(),params);
    expect(response.status).toBe(403);
    expect(mocks.models).not.toHaveBeenCalled();
    expect(mocks.location).not.toHaveBeenCalled();
  });
  it('enforces setup evidence, not uploaded AI photos or unverified manufacturer CAD',async()=>{
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const body=await response.json();
    const row=(key:string)=>body.data.checks.find((c:{key:string})=>c.key===key);
    expect(body.data.assetId).toBe(machine);
    expect(body.data.totalChecks).toBe(10);
    expect(row('location').state).toBe('configured');
    expect(row('parameters').state).toBe('configured');
    expect(row('photos').state).toBe('missing');
    expect(row('photos').detail).toContain('back');
    expect(row('cad').state).toBe('review');
    expect(row('cad').detail).toContain('unverified');
    expect(row('meters').state).toBe('review');
    expect(row('shifts').state).toBe('review');
    expect(row('production').state).toBe('missing');
    expect(body.data.physicalAcceptanceComplete).toBe(false);
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
  it('never counts invalid part targets or mismatched parent schedules as ready',async()=>{
    const part=component;
    mocks.pm.mockResolvedValue([
      calendar,
      {...usage,component:{...part,componentType:'assembly'}},
      {...calendar,schedule:{assetId:machine,isActive:true,componentId:'other'}},
      {...calendar,basis:'condition'},
    ]);
    mocks.schedules.mockResolvedValue([{component:null}]);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const row=(await response.json()).data.checks.find((c:{key:string})=>c.key==='pm');
    expect(row.state).toBe('review');
    expect(row.detail).toContain('1 calendar/time and 0 meter/usage');
    expect(row.detail).toContain('4 active task or schedule records');
  });
  it('flags unsupported schedule headers and effective legacy/direct cadence without rewriting history',async()=>{
    const part=component;
    mocks.pm.mockResolvedValue([
      {...calendar,maintenanceMode:'cbm'},
      {...calendar,basis:null},
      {...calendar,maintenanceMode:'cbm',schedule:{assetId:machine,isActive:true,componentId:part.id}},
      {...usage,basis:'calendar',schedule:{assetId:machine,isActive:true,componentId:part.id}},
    ]);
    mocks.schedules.mockResolvedValue([
      {component:part,recurrenceAuthority:'legacy_header',frequencyType:'event',frequencyValue:1},
      {component:part,recurrenceAuthority:'legacy_header',frequencyType:'weekly',frequencyValue:0},
      {component:part,recurrenceAuthority:'task',frequencyType:'time_day',frequencyValue:1},
      {component:part,recurrenceAuthority:'legacy_header',frequencyType:'meter_based',frequencyValue:5},
    ]);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const row=(await response.json()).data.checks.find((c:{key:string})=>c.key==='pm');
    expect(row.state).toBe('review');
    expect(row.detail).toContain('1 calendar/time and 1 meter/usage');
    expect(row.detail).toContain('4 active task or schedule records');
  });
  it('flags missing measurement identity and non-executable calendar/meter configurations',async()=>{
    mocks.componentPoints.mockResolvedValue([{inspectionType:'measurement',description:'OEM manual',normalRange:'{"max":10,"unit":"bar"}',parameterKey:null}]);
    mocks.pm.mockResolvedValue([
      calendar,usage,{...calendar,nextDueDate:null},{...calendar,pmTask:{...master,isActive:false}},
      {...usage,assetMeter:{...goodMeter,assetId:'foreign'}},{...usage,assetMeter:{...goodMeter,lastReadingAt:null}},
      {...usage,pmTask:{...master,plantId:'foreign'}},{...usage,nextDueReading:null},
    ]);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const rows=(await response.json()).data.checks;
    expect(rows.find((c:{key:string})=>c.key==='parameters')).toMatchObject({state:'review'});
    const pmRow=rows.find((c:{key:string})=>c.key==='pm');
    expect(pmRow.state).toBe('review');
    expect(pmRow.detail).toContain('1 calendar/time and 1 meter/usage');
    expect(pmRow.detail).toContain('6 active task or schedule records');
  });
  it('identifies disabled storage without exposing internal paths',async()=>{
    mocks.cadRoot.mockReturnValue(null);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const row=(await response.json()).data.checks.find((c:{key:string})=>c.key==='cad');
    expect(row.state).toBe('missing');
    expect(row.detail).toContain('not configured');
    expect(mocks.cadReady).not.toHaveBeenCalled();
  });
  it('reports unsafe CAD storage without leaking underlying filesystem errors',async()=>{
    mocks.cadReady.mockRejectedValue(new Error('Private filesystem path'));
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const row=(await response.json()).data.checks.find((c:{key:string})=>c.key==='cad');
    expect(row.state).toBe('missing');
    expect(row.detail).toContain('safety check');
    expect(row.detail).not.toContain('Private filesystem path');
  });
  it('requires source references and at least one measurement bound, but accepts visual checks and one-sided limits',async()=>{
    mocks.asset.mockResolvedValueOnce({
      id:machine,plantId:'plant-a',manufacturer:'OEM',model:'M-2026',serialNumber:'SN-100',
      specification:JSON.stringify({inspectionParameters:[
        {name:'Temperature',inspectionType:'measurement',unit:'C',min:null,max:90,reference:'Manual page 7'},
        {name:'Visual leak check',inspectionType:'visual',reference:'Manual page 8'},
        {name:'Pressure',inspectionType:'measurement',unit:'bar',min:null,max:null,reference:'Manual page 9'},
        {name:'Vibration',inspectionType:'measurement',unit:'mm/s',min:0,max:4.2,reference:' '},
      ]}),
    });
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const body=await response.json();
    const row=body.data.checks.find((c:{key:string})=>c.key==='parameters');
    expect(row.state).toBe('review');
    expect(row.detail).toContain('2 of 4 parameters');
  });
  it('flags unsourced active part inspection points independently of machine parameters',async()=>{
    mocks.componentPoints.mockResolvedValue([
      {inspectionType:'visual',description:'OEM manual',normalRange:null,parameterKey:null},
      {inspectionType:'measurement',description:null,normalRange:'{"max":10,"unit":"bar"}',parameterKey:'pressure'},
    ]);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const body=await response.json();
    const row=body.data.checks.find((c:{key:string})=>c.key==='parameters');
    expect(row.state).toBe('review');
    expect(row.detail).toContain('1 of 2 active part checkpoints');
    expect(mocks.componentPoints).toHaveBeenCalledWith({where:{isActive:true,component:{assetId:machine,lifecycleStatus:{not:'decommissioned'}}},
      select:{inspectionType:true,description:true,normalRange:true,parameterKey:true}});
  });
  it('does not count unrelated observed meters as production or hour-counter evidence',async()=>{
    mocks.meters.mockResolvedValue([
      {meterType:'production',unit:'tonne',lastReadingAt:null},
      {meterType:'runtime',unit:'hours',lastReadingAt:null},
      {meterType:'temperature',unit:'C',lastReadingAt:new Date()},
      {meterType:'runtime',unit:'minutes',lastReadingAt:new Date()},
    ]);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const body=await response.json();
    const row=body.data.checks.find((c:{key:string})=>c.key==='meters');
    expect(row.state).toBe('review');
    expect(row.detail).toContain('0/1 output meters and 0/1 runtime meters');
  });
  it('does not mark location configured without a current primary assignment',async()=>{
    mocks.location.mockResolvedValueOnce([]);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const body=await response.json();
    expect(body.data.checks.find((c:{key:string})=>c.key==='location').state).toBe('missing');
  });
  it('rejects mismatched assignment and level hierarchy systems',async()=>{
    mocks.location.mockResolvedValueOnce([
      {hierarchySystemId:'foreign',functionalLocation:{hierarchySystemId:'primary',hierarchyLevel:{hierarchySystemId:'primary'}}},
      {hierarchySystemId:'primary',functionalLocation:{hierarchySystemId:'primary',hierarchyLevel:{hierarchySystemId:'foreign'}}},
    ]);
    const response=await GET(request(),params);
    expect(response.status).toBe(200);
    const body=await response.json();
    expect(body.data.checks.find((c:{key:string})=>c.key==='location').state).toBe('missing');
  });
  it('queries the selected machine only and the real roster and photo tables',async()=>{
    await GET(request(),params);
    expect(mocks.location).toHaveBeenCalledWith({where:{
      assetId:machine,endedAt:null,
      functionalLocation:{
        status:'active',plantId:'plant-a',
        hierarchySystem:{isActive:true,isPrimary:true},
        hierarchyLevel:{isActive:true,allowAssetAssignment:true},
      },
    },select:{hierarchySystemId:true,functionalLocation:{select:{
      hierarchySystemId:true,hierarchyLevel:{select:{hierarchySystemId:true}},
    }}}});
    expect(mocks.component).toHaveBeenCalledWith({where:{assetId:machine,lifecycleStatus:'uncommissioned'}});
    expect(mocks.photos).toHaveBeenCalledWith(expect.objectContaining({
      where:{assetId:machine,visualType:'photo',isActive:true},
    }));
    expect(mocks.models).toHaveBeenCalledWith(expect.objectContaining({
      where:{assetId:machine,filePath:{startsWith:'/api/smart-anatomy/models/'}},
    }));
    expect(mocks.pm).toHaveBeenCalledWith(expect.objectContaining({
      where:{assetId:machine,isActive:true},
      select:{basis:true,maintenanceMode:true,pmType:true,pmTaskId:true,componentId:true,
        frequencyInterval:true,frequencyUnit:true,nextDueDate:true,nextDueReading:true,meterName:true,
        pmTask:{select:{plantId:true,isActive:true}},
        assetMeter:{select:{assetId:true,componentId:true,name:true,unit:true,isActive:true,lastReadingAt:true,currentValue:true}},
        component:{select:{id:true,assetId:true,componentType:true,lifecycleStatus:true}},
        schedule:{select:{assetId:true,isActive:true,componentId:true}}},
    }));
    expect(mocks.plans).toHaveBeenCalledTimes(2);
    const eligibleUser={status:'active',plantAccess:{some:{plantId:'plant-a'}}};
    expect(mocks.plans).toHaveBeenNthCalledWith(1,{where:{
      assetId:machine,plantId:'plant-a',productionDate:{gte:expect.any(Date),lt:expect.any(Date)},
    }});
    expect(mocks.plans).toHaveBeenNthCalledWith(2,{where:{
      assetId:machine,plantId:'plant-a',productionDate:{gte:expect.any(Date),lt:expect.any(Date)},
      shift:{isActive:true,plantId:'plant-a'},
      crew:{some:{isLeader:true,user:eligibleUser},none:{user:{NOT:eligibleUser}}},
    }});
  });
});
