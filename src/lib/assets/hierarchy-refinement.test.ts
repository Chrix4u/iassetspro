import {describe,it,expect} from 'vitest';
import {existingReferences,hierarchyRevision,parseHierarchyAdditions,reviewedAdditions,refinementCode} from './hierarchy-refinement';
const asset={id:'machine',plantId:'plant',name:'Stenter',assetTag:'ST-1',isActive:true};
const rows=[{id:'a',parentId:null,componentCode:'A',name:'Drive',componentType:'assembly',lifecycleStatus:'operational'},{id:'b',parentId:'a',componentCode:'B',name:'Motor',componentType:'component',lifecycleStatus:'operational'}];
const refs=existingReferences(rows);
const node=(ref='N1',parentRef='E1',name='Bearing')=>({ref,parentRef,name,componentType:'part',description:'Unverified candidate'});
const parse=(nodes:unknown[])=>parseHierarchyAdditions(JSON.stringify({nodes}),refs);
describe('additive AI hierarchy refinement',()=>{
 it('preserves exact existing references and deterministic revision',()=>{expect(refs[1]).toMatchObject({ref:'E2',parentRef:'E1',code:'B'});expect(hierarchyRevision(asset,rows)).toEqual(hierarchyRevision(asset,[...rows].reverse()));expect(hierarchyRevision(asset,rows)).not.toEqual(hierarchyRevision(asset,[{...rows[0],name:'Changed'},rows[1]]));});
 it('accepts ordered nested additions and empty proposals',()=>{expect(parse([node(),node('N2','N1','Seal')])).toHaveLength(2);expect(parse([])).toEqual([]);});
 it('rejects invalid or duplicate model additions',()=>{for(const bad of [[node('N1','E1',' motor ')],[node('N1','E999')],[node('N1','N2'),node('N2','N1')],[node(),node()],[{...node(),id:'forged'}],[{...node(),operation:'delete'}]])expect(()=>parse(bad)).toThrow();});
 it('requires selection closure and rejects fabricated IDs',()=>{const nodes=parse([node(),node('N2','N1','Seal')]);expect(()=>reviewedAdditions(nodes,['N2'])).toThrow();expect(()=>reviewedAdditions(nodes,['N3'])).toThrow();expect(reviewedAdditions(nodes,['N2','N1'])).toEqual(nodes);});
 it('generates stable distinct internal codes independent of AI output',()=>{expect(refinementCode('preview','N1')).not.toEqual(refinementCode('preview','N2'));});
});
