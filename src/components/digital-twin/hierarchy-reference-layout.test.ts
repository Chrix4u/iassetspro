import {describe,it,expect} from 'vitest';
import {buildHierarchyReference,directReferencePage} from './hierarchy-reference-layout';
const roots=[{id:'a',parentId:null,name:'Assembly',componentCode:'M-A01',componentType:'assembly'},{id:'c',parentId:'a',name:'Component',componentCode:'M-A01-C01',componentType:'component'},{id:'p',parentId:'c',name:'Part',componentCode:'M-A01-C01-P01',componentType:'part'}];
describe('hierarchy reference 3D layout',()=>{
 it('preserves exact ids and relationships and supports selected branches',()=>{const all=buildHierarchyReference(roots);expect(all.nodes.map(n=>[n.id,n.parentId])).toEqual([['a',null],['c','a'],['p','c']]);expect(all.nodes.every(n=>n.position.every(Number.isFinite))).toBe(true);expect(buildHierarchyReference(roots,'c').nodes.map(n=>n.id)).toEqual(['c','p']);});
 it('does not fabricate a cycle root or hidden geometry',()=>{const rows=[{...roots[0],parentId:'c'},roots[1]];expect(buildHierarchyReference(rows)).toMatchObject({nodes:[],unplaced:2});});
});

describe('direct coded reference navigation',()=>{
 it('shows machine root then exact child and leaf records without synthetic identities',()=>{expect(directReferencePage(roots,null,0).scene.nodes.map(n=>n.id)).toEqual(['a']);expect(directReferencePage(roots,'a',0).scene.nodes.map(n=>n.id)).toEqual(['a','c']);expect(directReferencePage(roots,'p',0).scene.nodes.map(n=>n.id)).toEqual(['p']);});
 it('keeps every direct child reachable by pages of bounded size',()=>{const rows=Array.from({length:13},(_,i)=>({...roots[1],id:'c'+i,componentCode:'M-C'+(i+1)}));const all=[roots[0],...rows];const visible=[0,1,2].flatMap(i=>directReferencePage(all,'a',i).scene.nodes.filter(n=>n.id!=='a').map(n=>n.id));expect(new Set(visible)).toEqual(new Set(rows.map(r=>r.id)));expect(directReferencePage(all,'a',99).index).toBe(2);});
});
