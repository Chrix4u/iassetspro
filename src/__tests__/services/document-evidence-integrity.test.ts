import {describe,it,expect,beforeEach,vi} from 'vitest';
const m=vi.hoisted(()=>({doc:vi.fn(),grant:vi.fn(),scope:vi.fn(),asset:vi.fn(),links:vi.fn(),update:vi.fn(),create:vi.fn(),raw:vi.fn(),docUpdate:vi.fn()}));
vi.mock('@/lib/db',()=>({db:{
  engineeringDocument:{findUnique:m.doc,update:m.docUpdate},userPlant:{findFirst:m.grant},asset:{findFirst:m.asset},
  pidTagLink:{findMany:m.links,update:m.update,create:m.create},
  $transaction:async(fn:(tx:unknown)=>Promise<unknown>)=>fn({engineeringDocument:{findUnique:m.doc},asset:{findFirst:m.asset},pidTagLink:{findMany:m.links,update:m.update,create:m.create},$queryRaw:m.raw}),
}}));
vi.mock('@/lib/auth',()=>({isAdmin:()=>false}));
vi.mock('@/lib/plant-scope',()=>({getPlantScope:m.scope,canAccessPlantStrict:(scope:{accessiblePlantIds:string[]},id:string)=>scope.accessiblePlantIds.includes(id)}));
import {documentPlantFilter,requireDocument} from '@/lib/document-access';
import {PidLinkingService} from '@/services/documents/pidLinking.service';
import {EdmsService} from '@/services/documents/edms.service';
import {DocumentIntelligenceService} from '@/services/documents/documentIntelligence.service';
import type {PlantScopeResult} from '@/lib/plant-scope';
import type {SessionData} from '@/lib/auth';
const scope={accessiblePlantIds:['a'],isSystemWide:false,isScoped:false,plantId:null} as PlantScopeResult;
const session={userId:'actor',roles:[],permissions:[]} as unknown as SessionData;
beforeEach(()=>{vi.resetAllMocks();m.doc.mockResolvedValue({id:'doc',plantId:'a',status:'draft'});m.grant.mockResolvedValue(null);m.links.mockResolvedValue([]);});
describe('document and P&ID integrity',()=>{
  it('does not widen a missing plant selection and rejects foreign plants',async()=>{
    expect(documentPlantFilter(scope,undefined)).toEqual({plantIds:['a']});
    expect(documentPlantFilter({...scope,accessiblePlantIds:[]},undefined)).toEqual({plantIds:[]});
    expect(()=>documentPlantFilter(scope,'b')).toThrow('Plant scope not authorized');
    await expect(requireDocument(scope,session,'doc',true)).rejects.toThrow('Plant write access required');
    m.doc.mockResolvedValue({id:'doc',plantId:'b'});
    await expect(requireDocument(scope,session,'doc')).rejects.toThrow('Plant scope not authorized');
  });
  it('rejects foreign assets and ambiguous duplicate links',async()=>{
    m.asset.mockResolvedValue(null);
    await expect(PidLinkingService.linkTag({documentId:'doc',tagNumber:'P-1',assetId:'foreign'})).rejects.toThrow('Asset must belong');
    expect(m.create).not.toHaveBeenCalled();
    m.links.mockResolvedValue([{id:'one'},{id:'two'}]);
    await expect(PidLinkingService.linkTag({documentId:'doc',tagNumber:'P-1'})).rejects.toThrow('Duplicate historical');
    expect(m.update).not.toHaveBeenCalled();
  });
  it('invalidates verification when a reviewed tag is changed',async()=>{
    m.links.mockResolvedValue([{id:'old',assetId:'old-asset',tagType:'equipment',isVerified:true}]);
    m.asset.mockResolvedValue({id:'new-asset'});
    await PidLinkingService.linkTag({documentId:'doc',tagNumber:'P-1',assetId:'new-asset'});
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({assetId:'new-asset',isVerified:false,verifiedById:null,verifiedAt:null})}));
  });
  it('blocks draft lifecycle bypass and does not claim extraction succeeded',async()=>{
    await expect(EdmsService.updateDocument('doc',{status:'issued'})).rejects.toThrow('approval workflow');
    await expect(EdmsService.updateDocument('doc',{plantId:'b'})).rejects.toThrow('ownership');
    m.doc.mockResolvedValue({id:'doc',plantId:'a',status:'issued'});
    await expect(EdmsService.updateDocument('doc',{title:'changed'})).rejects.toThrow('Only draft');
    expect(m.docUpdate).not.toHaveBeenCalled();
    expect(await DocumentIntelligenceService.extractText('untrusted-file.pdf','application/pdf')).toMatchObject({text:'',confidence:0,pageCount:0});
  });
});
