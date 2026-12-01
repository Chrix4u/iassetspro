import {beforeEach,describe,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';

const mocks=vi.hoisted(()=>({
  getSession:vi.fn(),hasPermission:vi.fn(),isAdmin:vi.fn(),
  getPlantScope:vi.fn(),canAccessPlantStrict:vi.fn(),
  asset:vi.fn(),components:vi.fn(),component:vi.fn(),
  createVisual:vi.fn(),updateMany:vi.fn(),audit:vi.fn(),lock:vi.fn(),transaction:vi.fn(),
  findVisual:vi.fn(),findSaved:vi.fn(),membership:vi.fn(),
}));
vi.mock('@/lib/auth',()=>({
  getSession:mocks.getSession,hasPermission:mocks.hasPermission,isAdmin:mocks.isAdmin,
}));
vi.mock('@/lib/plant-scope',()=>({
  getPlantScope:mocks.getPlantScope,canAccessPlantStrict:mocks.canAccessPlantStrict,
}));
vi.mock('@/lib/db',()=>({db:{
  asset:{findUnique:mocks.asset},
  componentRegistry:{findMany:mocks.components,findUnique:mocks.component},
  componentVisual:{create:mocks.createVisual,updateMany:mocks.updateMany,findUnique:mocks.findVisual},
  userPlant:{findFirst:mocks.membership},
  $transaction:mocks.transaction,
}}));
import {POST,PATCH} from '@/app/api/component-visuals/route';

const assetId='machine-a';
const payload=(hotspots:unknown,options:Record<string,unknown>={})=>({
  assetId,visualType:'photo',title:'Actual factory machine photograph',
  imageUrl:'https://example.com/site-real-machine.jpg',
  sourceProvider:'customer_supplied',cameraData:{viewpoint:'front'},
  hotspotData:hotspots,...options,
});
const req=(data:unknown)=>new NextRequest('http://localhost/api/component-visuals',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
});

beforeEach(()=>{
  vi.resetAllMocks();
  mocks.getSession.mockReturnValue({userId:'engineer'});
  mocks.hasPermission.mockImplementation((_session:unknown,permission:string)=>permission==='digital_twin.manage');
  mocks.isAdmin.mockReturnValue(false);
  mocks.getPlantScope.mockResolvedValue({denyAccess:false,plantId:'plant-a'});
  mocks.canAccessPlantStrict.mockImplementation((_scope:unknown,plantId:string)=>plantId==='plant-a');
  mocks.asset.mockResolvedValue({plantId:'plant-a'});
  mocks.components.mockResolvedValue([{id:'part-a'}]);
  mocks.createVisual.mockResolvedValue({id:'photo-a',assetId});
  mocks.audit.mockResolvedValue({id:'audit-a'});
  mocks.transaction.mockImplementation(async(callback:(tx:unknown)=>Promise<unknown>)=>
    callback({componentRegistry:{findMany:mocks.components},componentVisual:{create:mocks.createVisual,updateMany:mocks.updateMany,findUniqueOrThrow:mocks.findSaved},
      auditLog:{create:mocks.audit},$executeRawUnsafe:mocks.lock}));
});

describe('photo hotspot registration validates actual machine parts at first write',()=>{
  it('does not let a JSON URL impersonate a protected factory upload',async()=>{
    const response=await POST(req(payload([], {sourceProvider:'uploaded'})));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain('protected factory photo upload');
    expect(mocks.asset).not.toHaveBeenCalled();
    expect(mocks.createVisual).not.toHaveBeenCalled();
  });
  it('does not allow JSON to impersonate a protected drawing upload',async()=>{
    const response=await POST(req(payload([], {visualType:'technical_2d',sourceProvider:'uploaded'})));
    expect(response.status).toBe(400);
    expect(mocks.createVisual).not.toHaveBeenCalled();
  });
  it('saves external references without calling them protected uploads',async()=>{
    const external=payload([], {sourceProvider:'external_reference'});
    const response=await POST(req(external));
    expect(response.status).toBe(201);
    expect(mocks.createVisual).toHaveBeenCalledWith({data:expect.objectContaining({
      sourceProvider:'external_reference',
    })});
  });
  it('does not attempt a DB lookup without a valid session',async()=>{
    mocks.getSession.mockReturnValue(null);
    const response=await POST(req(payload([{componentId:'part-a',x:0.5,y:0.5}])));
    expect(response.status).toBe(401);
    expect(mocks.asset).not.toHaveBeenCalled();
  });
  it('refuses a foreign-plant photo and never validates or saves its component refs',async()=>{
    mocks.asset.mockResolvedValueOnce({plantId:'plant-b'});
    const response=await POST(req(payload([{componentId:'part-a',x:0.5,y:0.5}])));
    expect(response.status).toBe(404);
    expect(mocks.components).not.toHaveBeenCalled();
    expect(mocks.createVisual).not.toHaveBeenCalled();
  });
  it('rejects cross-machine component links before creating any visual',async()=>{
    mocks.components.mockResolvedValueOnce([]);
    const response=await POST(req(payload([{componentId:'foreign-part',x:0.5,y:0.5}])));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain('components of this machine');
    expect(mocks.components).toHaveBeenCalledWith({
      where:{assetId,id:{in:['foreign-part']}},select:{id:true},
    });
    expect(mocks.createVisual).not.toHaveBeenCalled();
  });
  it.each([
    [[{componentId:'part-a',x:-0.3,y:0.5}]],
    [[{componentId:'part-a',x:1.1,y:0.5}]],
    [[{componentId:'part-a',x:'0.5',y:0.5}]],
    [[{componentId:'part-a',x:null,y:0.5}]],
    [[{componentId:'part-a',x:0.5,y:NaN}]],
    ['not-an-array'],
  ])('rejects malformed, missing or off-image hotspot coordinates',async markers=>{
    const response=await POST(req(payload(markers)));
    expect(response.status).toBe(400);
    expect(mocks.createVisual).not.toHaveBeenCalled();
  });
  it('commits primary photo replacement, new visual and audit in one transaction',async()=>{
    const response=await POST(req(payload([{componentId:'part-a',x:0.3,y:0.7}],
      {isPrimary:true})));
    expect(response.status).toBe(201);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.lock).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      'iassetspro:component-visual-primary:machine-a:machine:photo',
    );
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where:{isPrimary:true,visualType:'photo',assetId,componentId:null},
      data:{isPrimary:false},
    });
    expect(mocks.createVisual).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledWith({data:expect.objectContaining({
      entityType:'component_visual',entityId:'photo-a',action:'create',
    })});
  });

  it('persists only normalized machine-scoped hotspot coordinates',async()=>{
    const response=await POST(req(payload([{componentId:' part-a ',x:0.15,y:0.85}])));
    expect(response.status).toBe(201);
    expect(mocks.components).toHaveBeenCalledWith({
      where:{assetId,id:{in:['part-a']}},select:{id:true},
    });
    expect(mocks.createVisual).toHaveBeenCalledWith({data:expect.objectContaining({
      assetId,visualType:'photo',
      hotspotData:JSON.stringify([{componentId:'part-a',x:0.15,y:0.85}]),
    })});
  });
});

describe('coded AI illustration annotation — reference only',()=>{
 const visual={id:'illustration-a',assetId,componentId:'assembly-a',visualType:'ai_realistic',sourceProvider:'specialist_ai',isActive:true,hotspotData:null};
 const marker={componentId:'part-a',x:.45,y:.55};
 const patch=(data:unknown)=>new NextRequest('http://localhost/api/component-visuals',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 beforeEach(()=>{
   mocks.findVisual.mockResolvedValue(visual);
   mocks.findSaved.mockResolvedValue({...visual,hotspotData:JSON.stringify([marker])});
   mocks.updateMany.mockResolvedValue({count:1});
   mocks.membership.mockResolvedValue({accessLevel:'write'});
 });
 it('saves manually placed direct child markers with non-certifying provenance and optimistic guard',async()=>{
   const response=await PATCH(patch({id:visual.id,expectedHotspotData:null,hotspotData:[marker]}));
   expect(response.status).toBe(200);
   expect(mocks.components).toHaveBeenLastCalledWith({where:{assetId,parentId:'assembly-a',id:{in:['part-a']}},select:{id:true}});
   expect(mocks.updateMany).toHaveBeenCalledWith({where:expect.objectContaining({id:visual.id,assetId,componentId:'assembly-a',sourceProvider:'specialist_ai',isActive:true,hotspotData:null}),data:{hotspotData:JSON.stringify([marker])}});
   const audit=mocks.audit.mock.calls[0][0].data;
   expect(JSON.parse(audit.newValues)).toMatchObject({annotationKind:'illustrative_reference',certifiesPhysicalGeometry:false,markerCount:1});
 });
 it('requires explicit saved revision and refuses a stale editor',async()=>{
   expect((await PATCH(patch({id:visual.id,hotspotData:[marker]}))).status).toBe(400);
   expect((await PATCH(patch({id:visual.id,expectedHotspotData:'[]',hotspotData:[marker]}))).status).toBe(409);
   expect(mocks.updateMany).not.toHaveBeenCalled();
 });
 it('refuses a competing save after the initial read',async()=>{
   mocks.updateMany.mockResolvedValue({count:0});
   expect((await PATCH(patch({id:visual.id,expectedHotspotData:null,hotspotData:[marker]}))).status).toBe(409);
   expect(mocks.audit).not.toHaveBeenCalled();
 });
 it('rejects duplicate child markers',async()=>{
   expect((await PATCH(patch({id:visual.id,expectedHotspotData:null,hotspotData:[marker,marker]}))).status).toBe(400);
   expect(mocks.updateMany).not.toHaveBeenCalled();
 });
 it('rejects a same-machine item outside the pictured branch',async()=>{
   mocks.components.mockResolvedValueOnce([{id:'part-a'}]).mockResolvedValueOnce([]);
   expect((await PATCH(patch({id:visual.id,expectedHotspotData:null,hotspotData:[marker]}))).status).toBe(400);
   expect(mocks.updateMany).not.toHaveBeenCalled();
 });
 it('rejects read-only plant membership',async()=>{
   mocks.membership.mockResolvedValue({accessLevel:'read'});
   expect((await PATCH(patch({id:visual.id,expectedHotspotData:null,hotspotData:[marker]}))).status).toBe(403);
   expect(mocks.updateMany).not.toHaveBeenCalled();
 });
 it('allows clearing markers without falsely certifying the image',async()=>{
   const response=await PATCH(patch({id:visual.id,expectedHotspotData:null,hotspotData:[]}));
   expect(response.status).toBe(200);
   expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({data:{hotspotData:'[]'}}));
 });
});
