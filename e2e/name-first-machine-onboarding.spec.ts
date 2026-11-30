import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {createAdapter} from '../src/lib/create-postgres-adapter';
import {initialDraftSelection,normalizeMachineDraft} from '../src/lib/assets/machine-draft-preview';
import type {NameResearch} from '../src/lib/assets/name-first-research';

test('reviewed machine proposal: one-time import, linked assemblies and retained evidence',async({request})=>{
 if(process.env.CI!=='true'||process.env.PLAYWRIGHT_BASE_URL!=='http://127.0.0.1:3000'||!process.env.DATABASE_URL?.includes('/platform_e2e?schema=public'))throw Error('Requires isolated platform CI');
 test.setTimeout(120000);
 const login=await request.post('/api/auth/login',{data:{username:'admin',password:'admin123'}});
 expect(login.status()).toBe(200);
 const user=(await login.json()).data,headers={Authorization:'Bearer '+user.token};
 const db=new PrismaClient({adapter:createAdapter(process.env.DATABASE_URL!)});
 try{
  const [p,c]=await Promise.all([request.get('/api/plants',{headers}),request.get('/api/asset-categories',{headers})]);
  expect(p.status()).toBe(200);expect(c.status()).toBe(200);
  const plant=(await p.json()).data[0],category=(await c.json()).data[0],suffix=Date.now().toString();
  const h=await request.post('/api/hierarchy-systems',{headers,data:{name:'CI discovery '+suffix,code:'CDA'+suffix,purpose:'functional_location',codeMode:'generated',isPrimary:false,levels:[{order:1,label:'CI installation',allowAssetAssignment:true}]}});
  expect(h.status(),await h.text()).toBe(201);const system=(await h.json()).data;
  const loc=await request.post('/api/functional-locations',{headers,data:{hierarchySystemId:system.id,hierarchyLevelId:system.levels[0].id,name:'CI installation '+suffix,codeSegment:'CDA'+suffix,plantId:plant.id}});
  expect(loc.status(),await loc.text()).toBe(201);
  const binding={machineName:'CI name-first pump',machineCode:'CI-AI-'+suffix,plantId:plant.id,categoryId:category.id,functionalLocationId:(await loc.json()).data.id};
  const research:NameResearch={status:'complete',provider:'zai',note:'Synthetic CI fixture, not external provider results',candidates:[{title:'Synthetic reference fixture',url:'https://www.skf.com/fixture.pdf',host:'www.skf.com',snippet:'Synthetic fixture only',published:null,kind:'manual',identityMatch:false}]};
  const machine=normalizeMachineDraft({name:binding.machineName,description:'Synthetic CI proposal',manufacturer:'Candidate only',model:'CI model',specification:{},criticality:'medium',purchaseCost:0,expectedLifeYears:0,subsystems:[{name:'Drive',description:'Candidate assembly',criticality:'medium',sourceRefs:[1],components:[{name:'Motor',description:'Candidate motor',criticality:'medium',specification:{},sourceRefs:[1],spareParts:[{name:'Bearing',code:'',category:'spare_part',unit:'each',unitCost:0,minStock:0,maxStock:0,supplier:'',specification:{},sourceRefs:[1]}]}]}],pmTemplates:[]},research);
  const previewId=randomUUID(),selection=initialDraftSelection(machine),endpoint='/api/assets/ai-generate';
  await db.auditLog.create({data:{userId:user.user.id,plantId:plant.id,entityType:'ai_asset_preview',entityId:previewId,action:'preview',newValues:JSON.stringify({binding,machine,research})}});
  const input={...binding,action:'commit',acknowledgeUnverified:true,previewId,selection};
  expect(await db.asset.count({where:{assetTag:binding.machineCode}})).toBe(0);
  expect((await request.post(endpoint,{headers,data:{...input,action:undefined}})).status()).toBe(400);
  expect((await request.post(endpoint,{headers,data:{...input,previewId:randomUUID()}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers,data:{...input,machineCode:binding.machineCode+'-OTHER'}})).status()).toBe(409);
  expect((await request.post(endpoint,{headers,data:{...input,selection:{assemblies:[],includePm:true}}})).status()).toBe(400);
  const race=await Promise.all([request.post(endpoint,{headers,data:input}),request.post(endpoint,{headers,data:input})]);
  expect(race.map(r=>r.status()).sort(),await Promise.all(race.map(r=>r.text()))+'').toEqual([201,409]);
  const imported=(await race.find(r=>r.status()===201)!.json()).data.asset;
  expect(imported).toMatchObject({assetTag:binding.machineCode,manufacturer:null,model:null,status:'standby'});
  const rows=await db.componentRegistry.findMany({where:{assetId:imported.id}});
  expect(rows).toHaveLength(2);
  const assembly=rows.find(r=>r.componentType==='assembly')!;
  expect(rows.find(r=>r.componentType==='component')).toMatchObject({parentId:assembly.id,lifecycleStatus:'uncommissioned'});
  const spare=await db.inventoryItem.findFirst({where:{itemCode:binding.machineCode+'-A01-C01-P01'}});
  expect(spare).toMatchObject({isActive:false,currentStock:0});
  const refs=await request.get('/api/assets/'+imported.id+'/engineering-sources',{headers});
  expect(refs.status(),await refs.text()).toBe(200);
  expect((await refs.json()).data.draftCandidates[0].url).toBe(research.candidates[0].url);
  expect((await request.post(endpoint,{headers,data:input})).status()).toBe(409);
 }finally{await db.$disconnect();}
});
