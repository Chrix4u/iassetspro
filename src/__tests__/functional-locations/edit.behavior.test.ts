import {beforeEach,describe,it,expect,vi} from 'vitest';
import {parseHierarchyEdit,parseLocationEdit,resolveEditedLocationCode} from '@/lib/functional-location/edit-policy';
const {tx,transaction}=vi.hoisted(()=>{
 const tx={$executeRaw:vi.fn(),hierarchySystem:{findFirst:vi.fn(),findUnique:vi.fn(),update:vi.fn(),findMany:vi.fn(),updateMany:vi.fn()},hierarchyLevel:{update:vi.fn(),create:vi.fn(),findMany:vi.fn()},functionalLocation:{findUnique:vi.fn(),update:vi.fn(),findMany:vi.fn()},userPlant:{findFirst:vi.fn()},maintenanceRequest:{count:vi.fn()},workOrder:{count:vi.fn()},auditLog:{create:vi.fn()}};
 return {tx,transaction:vi.fn(async(fn:(t:typeof tx)=>Promise<unknown>)=>fn(tx))};
});
vi.mock('@/lib/db',()=>({db:{$transaction:transaction}}));
import {editHierarchy,editLocation} from '@/lib/functional-location/edit-service';
const updatedAt=new Date('2026-12-01T00:00:00.000Z');
const form={updatedAt:updatedAt.toISOString(),name:'Corrected name',description:'Updated description'};
const system={id:'s',codeMode:'generated',codeSeparator:'-',allowCodeOverride:false};
const node={id:'node',updatedAt,name:'Old',description:null,locationCode:'SITE-A01',codeSegment:'01',plantId:'plant-a',hierarchySystem:system,hierarchyLevel:{codePrefix:'A'},parent:{locationCode:'SITE'},_count:{children:0,assetAssignments:0}};
const scope={plantId:'plant-a',accessiblePlantIds:['plant-a'],isScoped:true,isSystemWide:false,accessLevel:'write' as const};
beforeEach(()=>{vi.clearAllMocks();tx.functionalLocation.findUnique.mockResolvedValue(node);tx.userPlant.findFirst.mockResolvedValue({id:'grant'});tx.functionalLocation.update.mockResolvedValue({id:'node'});tx.maintenanceRequest.count.mockResolvedValue(0);tx.workOrder.count.mockResolvedValue(0);});
describe('guarded hierarchy and location editing',()=>{
 it('rejects overposting, duplicate or missing level identities and bad revisions',()=>{
  expect(()=>parseLocationEdit({...form,plantId:'other'})).toThrow();
  expect(()=>parseHierarchyEdit({...form,levels:[{id:'a',label:'A'},{id:'a',label:'B'}]})).toThrow();
  expect(()=>parseHierarchyEdit({...form,levels:[{id:'a',label:'A',order:0}]})).toThrow();
  expect(()=>parseLocationEdit({...form,updatedAt:'bad'})).toThrow();
 });
 it('changes names and descriptions without rewriting linked codes',async()=>{
  tx.functionalLocation.findUnique.mockResolvedValueOnce({...node,_count:{children:3,assetAssignments:2}});
  await editLocation('node',form,'actor',scope,false);
  expect(tx.functionalLocation.update).toHaveBeenCalledWith({where:{id:'node',updatedAt},data:{name:form.name,description:form.description,locationCode:node.locationCode,codeSegment:node.codeSegment}});
  expect(tx.auditLog.create).toHaveBeenCalledOnce();
 });
 it('derives generated codes and refuses manual overrides or linked code changes',()=>{
  const recode=parseLocationEdit({...form,codeSegment:'02'});
  expect(resolveEditedLocationCode(recode,node,system,'SITE','A',false)).toEqual({codeSegment:'02',locationCode:'SITE-A02'});
  expect(()=>resolveEditedLocationCode(recode,node,system,'SITE','A',true)).toThrow(/protected/);
  expect(()=>resolveEditedLocationCode(parseLocationEdit({...form,locationCode:'NEW'}),node,system,'SITE','A',false)).toThrow(/override/);
 });
 it('refuses inaccessible plants, global records, read-only grants, stale edits and historical recoding',async()=>{
  for(const plantId of ['plant-b',null]){tx.functionalLocation.findUnique.mockResolvedValueOnce({...node,plantId});await expect(editLocation('node',form,'actor',scope,false)).rejects.toMatchObject({status:403});}
  tx.userPlant.findFirst.mockResolvedValueOnce(null);await expect(editLocation('node',form,'actor',scope,false)).rejects.toMatchObject({status:403});
  await expect(editLocation('node',{...form,updatedAt:'2026-11-01T00:00:00.000Z'},'actor',scope,false)).rejects.toMatchObject({status:409});
  tx.maintenanceRequest.count.mockResolvedValueOnce(1);await expect(editLocation('node',{...form,codeSegment:'02'},'actor',scope,false)).rejects.toMatchObject({status:409});
  expect(tx.functionalLocation.update).not.toHaveBeenCalled();expect(tx.auditLog.create).not.toHaveBeenCalled();
 });
 it('previews a parent recode, rejects stale or foreign-plant effects, and applies exact reviewed changes',async()=>{
  const root={id:'root',parentId:null,hierarchyLevelId:'root-level',plantId:'plant-a',locationCode:'SITE',codeSegment:'SITE',updatedAt};
  const child={...node,id:'node',parentId:'root',hierarchyLevelId:'child-level',hierarchySystemId:'s'};
  const leaf={id:'leaf',parentId:'node',hierarchyLevelId:'child-level',plantId:'plant-a',locationCode:'SITE-A01-A03',codeSegment:'03',updatedAt};
  tx.functionalLocation.findUnique.mockResolvedValue(child);
  tx.functionalLocation.findMany.mockResolvedValue([root,child,leaf]);
  tx.hierarchyLevel.findMany.mockResolvedValue([{id:'root-level',codePrefix:null},{id:'child-level',codePrefix:'A'}]);
  const data={...form,codeSegment:'02'};
  await expect(editLocation('node',data,'actor',scope,false)).rejects.toMatchObject({status:409});
  const preview=await editLocation('node',{...data,codeReview:'preview'},'actor',scope,false) as {digest:string;affectedLocations:number};
  expect(preview.affectedLocations).toBe(2);
  expect(tx.functionalLocation.update).not.toHaveBeenCalled();
  await expect(editLocation('node',{...data,codeReview:'a'.repeat(64)},'actor',scope,false)).rejects.toMatchObject({status:409});
  tx.functionalLocation.findMany.mockResolvedValue([root,child,{...leaf,plantId:'plant-b'}]);
  await expect(editLocation('node',{...data,codeReview:'preview'},'actor',scope,false)).rejects.toMatchObject({status:403});
  tx.functionalLocation.findMany.mockResolvedValue([root,child,leaf]);
  await editLocation('node',{...data,codeReview:preview.digest},'actor',scope,false);
  expect(tx.functionalLocation.update).toHaveBeenCalledWith({where:{id:'leaf'},data:{locationCode:'SITE-A02-A03',codeSegment:'03'}});
  expect(tx.auditLog.create).toHaveBeenCalledTimes(3);
  expect(tx.maintenanceRequest.count).not.toHaveBeenCalled();
  expect(tx.workOrder.count).not.toHaveBeenCalled();
 });
 it('updates hierarchy labels with existing IDs, rejects substitution and audits together',async()=>{
  const old={...system,id:'s',code:'ORIGINAL',purpose:'custom',isPrimary:false,isActive:true,updatedAt,name:'Old',description:null,_count:{functionalLocations:0,assetAssignments:0},levels:[{id:'l1',order:1,label:'Area',description:null,isRequired:true,allowAssetAssignment:false,codePrefix:null,isActive:true}]};
  tx.hierarchySystem.findUnique.mockResolvedValue(old);tx.hierarchySystem.update.mockResolvedValue({id:'s'});tx.hierarchyLevel.update.mockResolvedValue({id:'l1'});tx.hierarchyLevel.create.mockResolvedValue({id:'l2'});
  await expect(editHierarchy('s',{...form,levels:[{id:'foreign',label:'Site'}]},'actor')).rejects.toMatchObject({status:409});
  await editHierarchy('s',{...form,levels:[{id:'l1',label:'Site'}]},'actor');
  expect(tx.hierarchyLevel.update).toHaveBeenCalledWith({where:{id:'l1',hierarchySystemId:'s'},data:{label:'Site',description:null,order:1,isRequired:true,allowAssetAssignment:false,codePrefix:null,isActive:true}});
  expect(tx.auditLog.create).toHaveBeenCalledOnce();
  tx.hierarchySystem.findUnique.mockResolvedValue({...old,_count:{functionalLocations:1,assetAssignments:0}});
  await expect(editHierarchy('s',{...form,code:'NEW',levels:[{id:'l1',label:'Site'}]},'actor')).rejects.toMatchObject({status:409});
  tx.hierarchySystem.findUnique.mockResolvedValue(old);
  const change={...form,code:'NEW',codeMode:'manual',levels:[{id:'l1',label:'Site',order:2},{id:null,label:'Company',order:1,isRequired:true}]};
  tx.hierarchySystem.findFirst.mockResolvedValue(null);
  const preview=await editHierarchy('s',{...change,codeReview:'preview'},'actor',true);
  expect(preview).toHaveProperty('digest');
  await editHierarchy('s',{...change,codeReview:(preview as {digest:string}).digest},'actor',true);
  expect(tx.hierarchyLevel.create).toHaveBeenCalledWith({data:expect.objectContaining({hierarchySystemId:'s',label:'Company',order:1})});
  expect(tx.hierarchySystem.update).toHaveBeenLastCalledWith({where:{id:'s',updatedAt},data:expect.objectContaining({code:'NEW',codeMode:'manual'})});
 });
});
