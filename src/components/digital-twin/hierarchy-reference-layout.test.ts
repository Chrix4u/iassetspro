import {describe,it,expect} from 'vitest';
import {buildHierarchyReference} from './hierarchy-reference-layout';
const roots=[{id:'a',parentId:null,name:'Assembly',componentCode:'M-A01',componentType:'assembly'},{id:'c',parentId:'a',name:'Component',componentCode:'M-A01-C01',componentType:'component'},{id:'p',parentId:'c',name:'Part',componentCode:'M-A01-C01-P01',componentType:'part'}];
describe('hierarchy reference 3D layout',()=>{
 it('preserves exact ids and relationships and supports selected branches',()=>{const all=buildHierarchyReference(roots);expect(all.nodes.map(n=>[n.id,n.parentId])).toEqual([['a',null],['c','a'],['p','c']]);expect(all.nodes.every(n=>n.position.every(Number.isFinite))).toBe(true);expect(buildHierarchyReference(roots,'c').nodes.map(n=>n.id)).toEqual(['c','p']);});
 it('does not fabricate a cycle root or hidden geometry',()=>{const rows=[{...roots[0],parentId:'c'},roots[1]];expect(buildHierarchyReference(rows)).toMatchObject({nodes:[],unplaced:2});});
});
