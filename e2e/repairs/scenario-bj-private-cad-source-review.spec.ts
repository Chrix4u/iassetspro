import {createHash,randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test,expect} from '@playwright/test';
import {auditedGlbMeshPaths} from '../../src/lib/smart-anatomy/mesh-source-paths';
import {getToken,lookupPlantId} from './helpers/api';

// This exercises the real private file, source digest, role and review API
// lifecycle using deliberately synthetic bytes and an illustrative GLB.
// The STEP-like transport fixture is NOT a converted engineering drawing.
// Never use these source claims or review attestations outside disposable CI.
test('UAT: private CAD original-source digest, exact mesh binding, independent approval and withdrawal',async({request})=>{
  const isolated=process.env.CI==='true'&&
    !!process.env.DATABASE_URL?.includes('/repairs_uat?')&&
    process.env.PLAYWRIGHT_BASE_URL==='http://127.0.0.1:3000';
  if(process.env.CI==='true'&&!isolated)throw new Error('Requires disposable Repairs UAT database');
  test.skip(!isolated,'Synthetic CAD review must never run on a customer database');
  test.setTimeout(120_000);
  const [planner,author,reviewer,viewer,otherPlant]=await Promise.all([
    getToken('planner'),getToken('engineer_a'),getToken('engineer_b'),
    getToken('plant_a_user'),getToken('plant_b_user'),
  ]);
  const plantId=await lookupPlantId(planner,'PLANT-A');
  const auth=(token:string)=>({Authorization:'Bearer '+token,'X-Plant-ID':plantId});
  const a=auth(author),b=auth(reviewer),v=auth(viewer),p=auth(planner);
  const other={Authorization:'Bearer '+otherPlant};
  const stamp=randomUUID().slice(0,8);
  const identity={manufacturer:'CI synthetic manufacturer',model:'CI synthetic model',serialNumber:'CI-SN-'+stamp};
  const categories=await request.get('/api/asset-categories',{headers:p});
  expect(categories.status(),await categories.text()).toBe(200);
  const categoryId=(await categories.json()).data[0]?.id;
  expect(categoryId).toBeTruthy();
  const created=await request.post('/api/assets',{headers:p,data:{
    name:'CI synthetic CAD fixture '+stamp,assetTag:'CI-CAD-'+stamp,
    plantId,categoryId,acquisitionCondition:'new',status:'operational',criticality:'medium',...identity,
  }});
  expect(created.status(),await created.text()).toBe(201);
  const assetId=(await created.json()).data.id;
  const glb=readFileSync('public/smart-anatomy-demos/original-centrifugal-pump.glb');
  const paths=[...auditedGlbMeshPaths(glb)];
  expect(paths.length).toBeGreaterThan(1);
  const original=Buffer.from("ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('CI synthetic transport fixture only'),'2;1');\nENDSEC;\nEND-ISO-10303-21;\n");
  const digest=(x:Uint8Array)=>createHash('sha256').update(x).digest('hex');
  const originalFileName='ci-not-engineering-source.step';
  const modelFileName='ci-illustrative-pump.glb';
  const note='Isolated CI synthetic transport test only; no OEM license, installed-machine identity or conversion asserted.';
  const manifest={
    schemaVersion:1,converter:'iAssetsPro offline OpenCascade assembly-preserving CAD handoff',
    sourceFileName:originalFileName,sourceFormat:'step',sourceOrigin:'licensed-oem',sourceNote:note,
    sourceSha256:digest(original),sourceByteLength:original.length,
    convertedFileName:modelFileName,glbSha256:digest(glb),glbByteLength:glb.length,
    sourceMeshCount:paths.length,sourceMeshInstances:paths.length,sourceAssemblyNodes:paths.length,
    sourceTriangles:1,declaredSourceUnits:'embedded',outputUnits:'meters',
    sourceAssemblyHierarchyPreserved:true,additionalPartsInferred:false,engineerApproved:false,
  };
  const uploadData={
    assetId,name:'CI synthetic CAD review '+stamp,sourceOrigin:'licensed-oem',sourceNote:note,
    oemManufacturer:identity.manufacturer,oemModel:identity.model,
    drawingRevision:'CI synthetic revision A',nameplateSerial:identity.serialNumber,
    file:{name:modelFileName,mimeType:'model/gltf-binary',buffer:glb},
    sourceManifest:{name:modelFileName+'.source.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manifest))},
  };
  const mismatch=await request.post('/api/smart-anatomy/models',{headers:a,multipart:{...uploadData,nameplateSerial:'CI-WRONG-SERIAL'}});
  expect(mismatch.status(),await mismatch.text()).toBe(409);
  const badManifest=await request.post('/api/smart-anatomy/models',{headers:a,multipart:{...uploadData,
    sourceManifest:{...uploadData.sourceManifest,buffer:Buffer.from(JSON.stringify({...manifest,glbSha256:'0'.repeat(64)}))},
  }});
  expect(badManifest.status(),await badManifest.text()).toBe(400);
  const upload=await request.post('/api/smart-anatomy/models',{headers:a,multipart:uploadData});
  expect(upload.status(),await upload.text()).toBe(201);
  const model=(await upload.json()).data;
  expect(model).toMatchObject({commissioned:false,checksum:digest(glb)});
  expect((await request.get(model.filePath)).status()).toBe(401);
  expect((await request.get(model.filePath,{headers:v})).status()).toBe(403);
  expect((await request.get(model.filePath,{headers:other})).status()).not.toBe(200);
  const authorFile=await request.get(model.filePath,{headers:a});
  expect(authorFile.status()).toBe(200);
  expect((await authorFile.body()).equals(glb)).toBe(true);
  const componentCode='CI-CAD-PART-'+stamp;
  const part=await request.post('/api/component-registry/bulk',{headers:a,data:{assetId,rows:[{
    componentCode,name:'CI simulated geometry target',componentType:'part',criticality:'medium',
  }]}});
  expect(part.status(),await part.text()).toBe(201);
  const components=await request.get('/api/component-registry?assetId='+encodeURIComponent(assetId),{headers:a});
  expect(components.status()).toBe(200);
  const componentId=(await components.json()).data.find((item:{componentCode:string})=>item.componentCode===componentCode)?.id;
  expect(componentId).toBeTruthy();
  const endpoint='/api/smart-anatomy/models/'+model.id;
  const review={sourceReviewed:true,geometryReviewed:true,componentMappingReviewed:true,
    unmappedNodesAcknowledged:true,reviewNote:'Synthetic CI maker-checker workflow; no physical certification.'};
  expect((await request.post(endpoint+'/commission',{headers:a,data:review})).status()).toBe(409);
  expect((await request.post(endpoint+'/commission',{headers:b,data:review})).status()).toBe(409);
  const binding={modelId:model.id,assetId,componentId,meshPath:paths[0],meshName:paths[0].split('/').at(-1)};
  const mapped=await request.post('/api/mesh-bindings',{headers:a,data:binding});
  expect(mapped.status(),await mapped.text()).toBe(201);
  expect((await request.post('/api/mesh-bindings',{headers:a,data:binding})).status()).toBe(409);
  const premature=await request.post(endpoint+'/commission',{headers:b,data:review});
  expect(premature.status(),await premature.text()).toBe(409);
  expect((await premature.json()).error).toMatch(/Original manufacturer CAD bytes were not independently verified/);
  const verify=(headers:Record<string,string>,bytes:Buffer)=>request.post(endpoint+'/verify-source',{headers,multipart:{
    sourceFile:{name:originalFileName,mimeType:'application/octet-stream',buffer:bytes},
  }});
  expect((await verify(a,original)).status()).toBe(409);
  expect((await verify(other,original)).status()).toBe(403);
  const tampered=Buffer.from(original);tampered[8]^=1;
  expect((await verify(b,tampered)).status()).toBe(409);
  const verified=await verify(b,original);
  expect(verified.status(),await verified.text()).toBe(200);
  expect((await verified.json()).data).toMatchObject({originalSourceDigestMatched:true,
    originalCadStored:false,manufacturerAuthenticityCertified:false});
  const state=await request.get(endpoint+'/status',{headers:b});
  expect(state.status()).toBe(200);
  expect((await state.json()).data.sourceEvidence.originalCadFileChecksumVerified).toBe(true);
  const approved=await request.post(endpoint+'/commission',{headers:b,data:review});
  expect(approved.status(),await approved.text()).toBe(200);
  expect((await approved.json()).data).toMatchObject({isActive:true,linkedComponents:1});
  const approvedFile=await request.get(model.filePath,{headers:v});
  expect(approvedFile.status()).toBe(200);
  expect((await approvedFile.body()).equals(glb)).toBe(true);
  const viewerStatus=await request.get(endpoint+'/status',{headers:v});
  expect(viewerStatus.status()).toBe(200);
  expect((await viewerStatus.json()).data).toMatchObject({status:'approved',sourceEvidence:null});
  // The new guided review must recognize approved OEM evidence, but never
  // mistake its source digest or illustrative bytes for physical authenticity.
  const engineering='/api/assets/'+assetId+'/engineering-evidence';
  const engineeringRead=await request.get(engineering,{headers:a});
  expect(engineeringRead.status(),await engineeringRead.text()).toBe(200);
  const initial=(await engineeringRead.json()).data;
  expect(initial.options).toEqual([expect.objectContaining({id:model.id,route:'oem-cad'})]);
  const submitted=await request.post(engineering,{headers:a,data:{
    action:'submit',expectedEventId:initial.latestEventId,route:'oem-cad',evidenceIds:[model.id],
    scopes:['identity','visuals'],reference:'Synthetic CAD transport test only; no authentic manufacturer or physical witness evidence.',
    limitations:'Illustrative mesh only; concealed equipment and physical authenticity not accepted.',
  }});
  expect(submitted.status(),await submitted.text()).toBe(201);
  const pending=(await (await request.get(engineering,{headers:b})).json()).data;
  expect(pending.canReview).toBe(true);
  const approvedEvidence=await request.post(engineering,{headers:b,data:{
    action:'approve',expectedEventId:pending.latestEventId,attested:true,
    note:'Independent synthetic CI workflow check; no actual OEM source certification.',
  }});
  expect(approvedEvidence.status(),await approvedEvidence.text()).toBe(200);
  expect((await (await request.get(engineering,{headers:b})).json()).data.status).toBe('approved');
  // Successful independent review and digest matching are not authenticity.
  const ready=await request.get('/api/assets/'+assetId+'/commissioning-readiness',{headers:p});
  expect(ready.status(),await ready.text()).toBe(200);
  const readiness=(await ready.json()).data;
  expect(readiness.physicalAcceptanceComplete).toBe(false);
  expect(readiness.checks.find((item:{key:string})=>item.key==='cad')).toMatchObject({state:'review'});
  expect((await request.post('/api/mesh-bindings',{headers:a,data:binding})).status()).toBe(409);
  const retired=await request.post(endpoint+'/withdraw',{headers:b,data:{reason:'Synthetic QA retirement of illustrative CAD revision.'}});
  expect(retired.status(),await retired.text()).toBe(200);
  expect((await retired.json()).data.isActive).toBe(false);
  expect((await request.get(model.filePath,{headers:v})).status()).toBe(403);
  expect((await request.get(model.filePath,{headers:other})).status()).not.toBe(200);
  expect((await request.post(endpoint+'/commission',{headers:b,data:review})).status()).toBe(409);
  expect((await verify(b,original)).status()).toBe(409);
  const retiredState=await request.get(endpoint+'/status',{headers:b});
  expect((await retiredState.json()).data).toMatchObject({status:'withdrawn',withdrawn:true,isActive:false});
  const staleEvidence=(await (await request.get(engineering,{headers:b})).json()).data;
  expect(staleEvidence.status).toBe('stale');
  expect(staleEvidence.options).toEqual([]);
  // Historical source bytes remain available to authorized engineers.
  const retained=await request.get(model.filePath,{headers:b});
  expect(retained.status()).toBe(200);
  expect((await retained.body()).equals(glb)).toBe(true);
});
