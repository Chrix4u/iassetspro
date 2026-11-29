import {test,expect} from '@playwright/test';
import {parameterRevisionSnapshot} from '../src/lib/component-parameter-revision';

test('isolated UAT: factory workbook atomically commissions machine, coded location, parts, OEM limits and part meters',async ({request})=>{
 test.skip(process.env.CI!=='true'||!process.env.DATABASE_URL?.includes('/platform_e2e?schema=public')||
  process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000','Only isolated platform CI may create commissioning fixtures');
 test.setTimeout(95_000);
 const login=await request.post('/api/auth/login',{data:{username:'admin',password:'admin123'}});
 expect(login.status()).toBe(200);
 const token=(await login.json()).data.token as string;
 const headers={Authorization:'Bearer '+token};
 const [plantsRes,categoriesRes]=await Promise.all([
  request.get('/api/plants',{headers}),request.get('/api/asset-categories',{headers})]);
 expect(plantsRes.status()).toBe(200);
 expect(categoriesRes.status()).toBe(200);
 const plants=(await plantsRes.json()).data as Array<{id:string;code:string}>;
 const categories=(await categoriesRes.json()).data as Array<{id:string;code:string}>;
 expect(plants.length).toBeGreaterThan(0);expect(categories.length).toBeGreaterThan(0);
 const plant=plants[0],category=categories[0],suffix=String(Date.now());
 const hierarchy=await request.post('/api/hierarchy-systems',{headers,data:{
  name:'CI Commissioning '+suffix,code:'CI'+suffix,purpose:'functional_location',
  codeMode:'generated',isPrimary:false,levels:[{order:1,label:'CI Machine Location',allowAssetAssignment:true}],
 }});
 expect(hierarchy.status()).toBe(201);
 const system=(await hierarchy.json()).data as {id:string;levels:Array<{id:string}>};
 expect(system.levels.length).toBe(1);
 const loc=await request.post('/api/functional-locations',{headers,data:{
  hierarchySystemId:system.id,hierarchyLevelId:system.levels[0].id,
  name:'CI Test Installation '+suffix,codeSegment:'CI'+suffix,plantId:plant.id,
 }});
 expect(loc.status(),await loc.text()).toBe(201);
 const locationCode=(await loc.json()).data.locationCode as string;
 const machineCode='CI-ONB-'+suffix,partCode='CI-ONB-MOTOR-'+suffix;
 const assemblyCode='CI-ONB-DRIVE-'+suffix,subassemblyCode='CI-ONB-SHAFT-'+suffix;
 const data={
  Machines:[{machineCode,machineName:'Isolated CI Machine',plantCode:plant.code,
    categoryCode:category.code,locationCode,manufacturer:'CI simulated OEM',model:'Isolation',
    serialNumber:'CI-SN-'+suffix,criticality:'high',description:'No customer production data'}],
  Parts:[{machineCode,componentCode:partCode,name:'Motor bearing',componentType:'part',
   parentCode:subassemblyCode,manufacturer:'CI',modelNumber:'CI-M-1',criticality:'high'},
   {machineCode,componentCode:subassemblyCode,name:'Shaft assembly',componentType:'subassembly',parentCode:assemblyCode,manufacturer:'CI',modelNumber:'CI-S-1',criticality:'high'},
   {machineCode,componentCode:assemblyCode,name:'Drive assembly',componentType:'assembly',parentCode:'',manufacturer:'CI',modelNumber:'CI-D-1',criticality:'high'}],
  Parameters:[
   {ownerType:'machine',ownerCode:machineCode,name:'Temperature',inspectionType:'measurement',
    unit:'°C',min:0,max:90,reference:'CI reference only'},
   {ownerType:'part',ownerCode:partCode,name:'Vibration',inspectionType:'measurement',
    unit:'mm/s',min:0,max:4.2,reference:'CI-only threshold'}],
  Meters:[
   {ownerType:'part',ownerCode:partCode,name:'Motor running hours '+suffix,meterType:'runtime',unit:'hours',initialValue:155},
   {ownerType:'part',ownerCode:partCode,name:'Zero running hours '+suffix,meterType:'runtime',unit:'hours',initialValue:0},
   {ownerType:'machine',ownerCode:machineCode,name:'Unobserved hours '+suffix,meterType:'runtime',unit:'hours',initialValue:''},
  ],
  Visuals:[],
 };
 const invalid=await request.post('/api/assets/onboard-bulk',{headers,data:{
  ...data,Parts:[{...data.Parts[0],parentCode:'NOT-A-REAL-PARENT'},...data.Parts.slice(1)],dryRun:true}});
 expect(invalid.status()).toBe(400);
 // A validly coded but circular hierarchy must also fail before any writes.
 const cyclic=await request.post('/api/assets/onboard-bulk',{headers,data:{...data,
  Parts:data.Parts.map(p=>p.componentCode===assemblyCode?{...p,parentCode:partCode}:p),dryRun:false}});
 expect(cyclic.status(),await cyclic.text()).toBe(400);
 const missing=await request.get('/api/assets?search='+machineCode,{headers});
 expect((await missing.json()).data.some((a:{assetTag:string})=>a.assetTag===machineCode)).toBe(false);
 const dry=await request.post('/api/assets/onboard-bulk',{headers,data:{...data,dryRun:true}});
 expect(dry.status(),await dry.text()).toBe(200);
 expect((await dry.json()).data.counts).toMatchObject({machines:1,parts:3,parameters:2,meters:3});
 const commit=await request.post('/api/assets/onboard-bulk',{headers,data:{...data,dryRun:false}});
 expect(commit.status(),await commit.text()).toBe(201);
 const imported=(await commit.json()).data;
 expect(imported.counts.machines).toBe(1);
 const machineId=imported.machineIds[0] as string;
 const detail=await request.get('/api/assets/'+machineId,{headers});
 expect(detail.status()).toBe(200);
 const m=(await detail.json()).data;
 expect(m.assetTag).toBe(machineCode);
 expect(JSON.parse(m.specification).inspectionParameters[0].max).toBe(90);
 const list=await request.get('/api/component-registry?assetId='+machineId,{headers});
 expect(list.status()).toBe(200);
 const parts=(await list.json()).data as Array<{id:string;componentCode:string;parentId:string|null;componentType:string}>;
 const part=parts.find(p=>p.componentCode===partCode);
 expect(part?.id).toBeTruthy();
 const assembly=parts.find(p=>p.componentCode===assemblyCode);
 const subassembly=parts.find(p=>p.componentCode===subassemblyCode);
 expect(parts).toHaveLength(3);
 expect(assembly?.id).toBeTruthy();expect(subassembly?.id).toBeTruthy();
 expect(assembly).toMatchObject({parentId:null,componentType:'assembly'});
 expect(subassembly).toMatchObject({parentId:assembly!.id,componentType:'subassembly'});
 expect(part).toMatchObject({parentId:subassembly!.id,componentType:'part'});
 const checks=await request.get('/api/component-registry/'+part!.id+'/inspections',{headers});
 expect(checks.status(),await checks.text()).toBe(200);
 const rows=(await checks.json()).data;
 expect(rows.some((row:{name:string;normalRange:string})=>row.name==='Vibration'&&JSON.parse(row.normalRange).max===4.2)).toBe(true);
 // Controlled part commissioning: add a new OEM checkpoint without rebuilding the part.
 const vibration=rows.find((row:{name:string})=>row.name==='Vibration');
 expect(vibration?.id).toBeTruthy();
 const baseline=parameterRevisionSnapshot(rows);
 const revisedDefinition={
  id:vibration.id,key:vibration.parameterKey||'vibration',name:vibration.name,
  inspectionType:'measurement',unit:'mm/s',min:0,max:4.2,reference:'CI-only threshold',
 };
 const revision=await request.patch('/api/component-registry/'+part!.id+'/inspections',{headers,data:{
  expectedSnapshot:baseline,parameters:[
   revisedDefinition,
   {name:'Sound',inspectionType:'measurement',unit:'dB',min:0,max:85,reference:'CI-only acoustic limit'},
  ],
 }});
 expect(revision.status(),await revision.text()).toBe(200);
 expect((await revision.json()).data).toMatchObject({added:1,retained:1});
 const stale=await request.patch('/api/component-registry/'+part!.id+'/inspections',{headers,data:{
  expectedSnapshot:baseline,parameters:[revisedDefinition],
 }});
 expect(stale.status(),await stale.text()).toBe(409);
 const revisedRead=await request.get('/api/component-registry/'+part!.id+'/inspections',{headers});
 expect(revisedRead.status()).toBe(200);
 const revisedPoints=(await revisedRead.json()).data;
 expect(revisedPoints.some((row:{name:string})=>row.name==='Sound')).toBe(true);
 const recorded=await request.post('/api/component-registry/'+part!.id+'/inspections',{headers,data:{
  inspectionPointId:vibration.id,result:'pass',value:'2.5',findings:'Isolated CI verified instrument check',
 }});
 expect(recorded.status(),await recorded.text()).toBe(201);
 const locked=await request.patch('/api/component-registry/'+part!.id+'/inspections',{headers,data:{
  expectedSnapshot:parameterRevisionSnapshot(revisedPoints),
  parameters:[{...revisedDefinition,max:8},{
   name:'Sound',inspectionType:'measurement',unit:'dB',min:0,max:85,reference:'CI-only acoustic limit',
   id:revisedPoints.find((row:{name:string})=>row.name==='Sound').id,
  }],
 }});
 expect(locked.status(),await locked.text()).toBe(409);

 // Rejected engineering limits must not modify recorded checkpoints.
 const rejected=await request.patch('/api/component-registry/'+part!.id+'/inspections',{
  headers,data:{expectedSnapshot:parameterRevisionSnapshot(revisedPoints),
   parameters:[{...revisedDefinition,min:30,max:4}]},
 });
 expect(rejected.status(),await rejected.text()).toBe(400);
 const anonymous=await request.patch('/api/component-registry/'+part!.id+'/inspections',{
  data:{expectedSnapshot:parameterRevisionSnapshot(revisedPoints),parameters:[revisedDefinition]},
 });
 expect(anonymous.status()).toBe(401);

 const meter=await request.get('/api/assets/'+machineId+'/meters',{headers});
 expect(meter.status(),await meter.text()).toBe(200);
 expect((await meter.json()).data.some((r:{componentId:string;currentValue:number;name:string})=>
  r.componentId===part!.id&&r.currentValue===155&&r.name.startsWith(partCode+' · '))).toBe(true);
 const registered=(await meter.json()).data;
 const observed=registered.find((x:{name:string})=>x.name===partCode+' · Zero running hours '+suffix);
 const unobserved=registered.find((x:{name:string})=>x.name==='Unobserved hours '+suffix);
 expect(observed?.currentValue).toBe(0);
 expect(observed?.lastReadingAt).toBeTruthy();
 expect(unobserved?.currentValue).toBe(0);
 expect(unobserved?.lastReadingAt).toBeNull();
 // Real cumulative readings are authoritative only if chronological and nondecreasing.
 const meterUrl='/api/assets/'+machineId+'/meters/'+observed.id;
 const accepted=await request.patch(meterUrl,{headers,data:{value:10}});
 expect(accepted.status(),await accepted.text()).toBe(200);
 const decrease=await request.patch(meterUrl,{headers,data:{value:5}});
 expect(decrease.status(),await decrease.text()).toBe(400);
 const oldDate=new Date(new Date(observed.lastReadingAt).getTime()-60_000).toISOString();
 const staleMeterReading=await request.patch(meterUrl,{headers,data:{value:12,readingDate:oldDate}});
 expect(staleMeterReading.status(),await staleMeterReading.text()).toBe(400);
 const missingValue=await request.patch(meterUrl,{headers,data:{value:''}});
 expect(missingValue.status(),await missingValue.text()).toBe(400);
 const after=await request.get('/api/assets/'+machineId+'/meters',{headers});
 expect(after.status()).toBe(200);
 const retained=(await after.json()).data.find((row:{id:string})=>row.id===observed.id);
 expect(retained.currentValue).toBe(10);
 const duplicate=await request.post('/api/assets/onboard-bulk',{headers,data:{...data,dryRun:false}});
 expect(duplicate.status()).toBe(409);
});


test('isolated UAT: manual component create and edit keep digital twins on their own machine and plant',async({request})=>{
 if(process.env.CI!=='true'||!process.env.DATABASE_URL?.includes('/platform_e2e?schema=public')||
  process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000'){
  throw new Error('Requires isolated platform CI');
 }
 test.setTimeout(90_000);
 const login=await request.post('/api/auth/login',{data:{username:'admin',password:'admin123'}});
 expect(login.status()).toBe(200);
 const headers={Authorization:'Bearer '+(await login.json()).data.token};
 const assetsResponse=await request.get('/api/assets?limit=100',{headers});
 expect(assetsResponse.status()).toBe(200);
 const assets=(await assetsResponse.json()).data as Array<{id:string;plantId:string;categoryId:string}>;
 const first=assets.find(a=>a.plantId&&a.categoryId);
 expect(first).toBeTruthy();
 const suffix=String(Date.now());
 // Create a deterministic second plant and machine in the isolated CI database.
 const plantFixture=await request.post('/api/plants',{headers,data:{
  name:'CI secondary plant '+suffix,code:'CI-TP-'+suffix,
 }});
 expect(plantFixture.status(),await plantFixture.text()).toBe(201);
 const otherPlantId=(await plantFixture.json()).data.id as string;
 const machineFixture=await request.post('/api/assets',{headers,data:{
  name:'CI secondary machine '+suffix,assetTag:'CI-TP-M-'+suffix,
  categoryId:first!.categoryId,plantId:otherPlantId,acquisitionCondition:'new',
  status:'operational',criticality:'medium',
 }});
 expect(machineFixture.status(),await machineFixture.text()).toBe(201);
 const other={id:(await machineFixture.json()).data.id as string,plantId:otherPlantId};
 const machine=await request.post('/api/assets',{headers,data:{
  name:'CI twin integrity machine '+suffix,assetTag:'CI-TWIN-'+suffix,
  categoryId:first!.categoryId,plantId:first!.plantId,acquisitionCondition:'new',
  status:'operational',criticality:'medium',
 }});
 expect(machine.status(),await machine.text()).toBe(201);
 const assetId=(await machine.json()).data.id as string;
 const twinResponse=await request.post('/api/digital-twins',{headers,data:{assetId,name:'CI twin '+suffix}});
 expect(twinResponse.status(),await twinResponse.text()).toBe(201);
 const twinId=(await twinResponse.json()).data.id as string;
 const endpoint='/api/component-registry';
 const input={componentCode:'CI-TWIN-PART-'+suffix,name:'CI bearing',componentType:'part',assetId,twinId};
 const bad=await request.post(endpoint,{headers,data:{...input,assetId:other.id}});
 expect(bad.status(),await bad.text()).toBe(400);
 const scoped=await request.post(endpoint,{headers:{...headers,'X-Plant-ID':other.plantId},data:{...input,assetId:other.id}});
 expect(scoped.status(),await scoped.text()).toBe(404);
 const orphan=await request.post(endpoint,{headers,data:{...input,assetId:null}});
 expect(orphan.status(),await orphan.text()).toBe(400);
 const good=await request.post(endpoint,{headers,data:input});
 expect(good.status(),await good.text()).toBe(201);
 const id=(await good.json()).data.id as string;
 const move=await request.put(endpoint+'/'+id,{headers,data:{assetId:other.id}});
 expect(move.status(),await move.text()).toBe(400);
 const unchanged=await request.get(endpoint+'/'+id,{headers});
 expect(unchanged.status()).toBe(200);
 expect((await unchanged.json()).data).toMatchObject({assetId,twinId});
 const otherPart=await request.post(endpoint,{headers,data:{...input,twinId:null,assetId:other.id,componentCode:'CI-OTHER-PART-'+suffix}});
 expect(otherPart.status(),await otherPart.text()).toBe(201);
 const otherId=(await otherPart.json()).data.id as string;
 const link=await request.put(endpoint+'/'+otherId,{headers,data:{twinId}});
 expect(link.status(),await link.text()).toBe(400);
 const scopedLink=await request.put(endpoint+'/'+otherId,{headers:{...headers,'X-Plant-ID':other.plantId},data:{twinId}});
 expect(scopedLink.status(),await scopedLink.text()).toBe(404);
 const otherUnchanged=await request.get(endpoint+'/'+otherId,{headers});
 expect(otherUnchanged.status()).toBe(200);
 expect((await otherUnchanged.json()).data).toMatchObject({assetId:other.id,twinId:null});
 const duplicate={...input,componentCode:'CI-RACE-PART-'+suffix,twinId:null};
 const race=await Promise.all([request.post(endpoint,{headers,data:duplicate}),request.post(endpoint,{headers,data:duplicate})]);
 expect(race.map(r=>r.status()).sort()).toEqual([201,409]);
 const list=await request.get(endpoint+'?assetId='+assetId+'&search='+duplicate.componentCode,{headers});
 expect(list.status()).toBe(200);
 expect((await list.json()).data).toHaveLength(1);
});
