import {describe,it,expect,vi} from 'vitest';
import {planRecoding,reviewPlan,confirmReview,readCodeReview,applyRecoding,type RecodeNode} from '@/lib/functional-location/recode';
import type {Prisma} from '@prisma/client';
const time=new Date('2026-12-01T00:00:00.000Z');
const rules={codeMode:'generated',codeSeparator:'-',allowCodeOverride:false};
const prefixes=new Map([['root','P'],['child','D'],['leaf','S']]);
const nodes:RecodeNode[]=[
 {id:'c',parentId:'b',hierarchyLevelId:'leaf',plantId:'plant',locationCode:'P01-D02-S03',codeSegment:'03',updatedAt:time},
 {id:'a',parentId:null,hierarchyLevelId:'root',plantId:'plant',locationCode:'P01',codeSegment:'01',updatedAt:time},
 {id:'b',parentId:'a',hierarchyLevelId:'child',plantId:'plant',locationCode:'P01-D02',codeSegment:'02',updatedAt:time},
];
describe('reviewed recoding',()=>{
 it('cascades a parent segment change through every generated descendant regardless of input order',()=>{
  const changes=planRecoding(nodes,rules,rules,prefixes,prefixes,{id:'a',code:'P09',segment:'09'});
  expect(changes.map(x=>[x.id,x.newCode])).toEqual([['a','P09'],['b','P09-D02'],['c','P09-D02-S03']]);
  expect(nodes[0].locationCode).toBe('P01-D02-S03');
 });
 it('rebuilds all affected prefixes and separators',()=>{
  const next=new Map(prefixes);next.set('child','DEP');
  expect(planRecoding(nodes,rules,{...rules,codeSeparator:'/'},prefixes,next).map(x=>x.newCode)).toEqual(['P01/DEP02','P01/DEP02/S03']);
 });
 it('preserves independent manual and mixed override codes, including their generated descendants',()=>{
  const mixed={...rules,codeMode:'mixed',allowCodeOverride:true};
  const records=nodes.map(n=>n.id==='b'?{...n,locationCode:'OVERRIDE'}:n.id==='c'?{...n,locationCode:'OVERRIDE-S03'}:n);
  expect(planRecoding(records,mixed,mixed,prefixes,prefixes,{id:'a',code:'P09',segment:'09'}).map(x=>x.id)).toEqual(['a']);
  const manual={...rules,codeMode:'manual'};
  expect(planRecoding(nodes,manual,manual,prefixes,prefixes,{id:'a',code:'NEW',segment:null}).map(x=>x.id)).toEqual(['a']);
 });
 it('rejects duplicate codes, invalid trees and nonconforming generated legacy codes',()=>{
  const conflict={...nodes[1],id:'other',locationCode:'P09',codeSegment:'09'};
  expect(()=>planRecoding([...nodes,conflict],rules,rules,prefixes,prefixes,{id:'a',code:'P09',segment:'09'})).toThrow(/conflict/);
  expect(()=>planRecoding(nodes.filter(n=>n.id!=='a'),rules,rules,prefixes,prefixes)).toThrow(/parent/);
  const broken=nodes.map(n=>n.id==='b'?{...n,locationCode:'OLD'}:n);
  expect(()=>planRecoding(broken,rules,rules,prefixes,prefixes,{id:'a',code:'P09',segment:'09'})).toThrow(/legacy/);
 });
 it('binds confirmation to actor, submitted fields, baseline and affected codes',()=>{
  const change=planRecoding(nodes,rules,rules,prefixes,prefixes,{id:'a',code:'P09',segment:'09'});
  const preview=reviewPlan('actor','location','a',{segment:'09'},nodes,change);
  expect(preview.affectedLocations).toBe(3);
  expect(()=>confirmReview({preview:false,digest:preview.digest},preview)).not.toThrow();
  for(const other of [reviewPlan('other','location','a',{segment:'09'},nodes,change),reviewPlan('actor','location','a',{segment:'08'},nodes,change),reviewPlan('actor','location','a',{segment:'09'},[],change)])expect(()=>confirmReview({preview:false,digest:preview.digest},other)).toThrow(/changed/);
  expect(()=>readCodeReview({codeReview:'invalid'})).toThrow();
 });
 it('writes only live location codes by stable IDs and records an audit for each affected record',async()=>{
  const update=vi.fn(),create=vi.fn();
  const tx={functionalLocation:{update},auditLog:{create}} as unknown as Prisma.TransactionClient;
  const changes=planRecoding(nodes,rules,rules,prefixes,prefixes,{id:'a',code:'P09',segment:'09'});
  await applyRecoding(tx,changes,'actor');
  expect(update).toHaveBeenCalledTimes(6);
  expect(update).toHaveBeenLastCalledWith({where:{id:'c'},data:{locationCode:'P09-D02-S03',codeSegment:'03'}});
  expect(create).toHaveBeenCalledTimes(3);
  expect(create.mock.calls[0][0].data.oldValues).toContain('P01');
 });
});
