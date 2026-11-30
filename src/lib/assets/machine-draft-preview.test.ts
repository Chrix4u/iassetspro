import {describe,it,expect} from 'vitest';
import {normalizeMachineDraft,initialDraftSelection,applyDraftSelection,sameDraftBinding} from './machine-draft-preview';
import {noNameResearch} from './name-first-research';
const fixture={name:'Pump',description:'Draft',manufacturer:'',model:'',specification:{},criticality:'medium',purchaseCost:0,expectedLifeYears:0,subsystems:[{name:'Drive',description:'Draft',criticality:'medium',sourceRefs:[1],components:[{name:'Motor',description:'Draft',criticality:'medium',specification:{},sourceRefs:[1],spareParts:[]}]}],pmTemplates:[{title:'Check',type:'inspection',category:'mechanical',frequencyType:'monthly',estimatedDuration:1,priority:'medium',tasks:[]}]};
describe('machine proposal review',()=>{
 it('rejects empty hierarchy and clears unsupported source references',()=>{expect(()=>normalizeMachineDraft({...fixture,subsystems:[]},noNameResearch())).toThrow();expect(normalizeMachineDraft(fixture,noNameResearch()).subsystems[0].components[0].sourceRefs).toEqual([]);});
 it('excludes stale PM after edits and rejects duplicate indexes',()=>{const d=normalizeMachineDraft(fixture,noNameResearch()),s=initialDraftSelection(d);expect(applyDraftSelection(d,s).pmTemplates).toHaveLength(1);s.assemblies[0].components[0].name='Corrected motor';expect(applyDraftSelection(d,s).pmTemplates).toEqual([]);s.assemblies[0].components.push({...s.assemblies[0].components[0]});expect(()=>applyDraftSelection(d,s)).toThrow();});
 it('binds the import to the same identity and installation',()=>{const b={machineName:'Pump',machineCode:null,plantId:'a',categoryId:null,functionalLocationId:'loc'};expect(sameDraftBinding(b,b)).toBe(true);expect(sameDraftBinding(b,{...b,plantId:'b'})).toBe(false);});
});
