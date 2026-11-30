import {z} from 'zod';
import type {NameResearch,LiveGroundedAnswer} from './name-first-research';
const name=z.string().trim().min(1).max(200),text=z.string().max(4000),num=z.number().finite().min(0).max(1e12),crit=z.enum(['critical','high','medium','low']);
const spec=z.record(z.string().max(120),z.union([z.string().max(1000),z.number().finite(),z.boolean()])).refine(x=>Object.keys(x).length<=60);
const refs=z.array(z.number().int().min(1).max(12)).max(12).optional();
const origin=z.enum(['ai_suggestion','reviewer_proposal']).optional();
const part=z.object({name,code:text,category:z.enum(['spare_part','consumable','tool']),unit:name,unitCost:num,minStock:num,maxStock:num,supplier:text,specification:spec,sourceRefs:refs,draftOrigin:origin});
const component=z.object({name,description:text,criticality:crit,specification:spec,spareParts:z.array(part).max(12),sourceRefs:refs,draftOrigin:origin});
const assembly=z.object({name,description:text,criticality:crit,components:z.array(component).min(1).max(40),sourceRefs:refs,draftOrigin:origin});
const task=z.object({description:text,taskType:z.enum(['check','inspect','measure','lubricate','replace','record']),estimatedMinutes:num,requiredParts:z.array(z.object({partName:name,quantity:num,unit:name})).max(20)});
const template=z.object({title:name,type:z.enum(['inspection','preventive','predictive']),category:name,frequencyType:z.enum(['daily','weekly','monthly','quarterly','semiannual','annual']),estimatedDuration:num,priority:crit,tasks:z.array(task).max(30)});
const draftSchema=z.object({name,description:text,manufacturer:z.string().max(200),model:z.string().max(200),specification:spec,criticality:crit,purchaseCost:num,expectedLifeYears:num,subsystems:z.array(assembly).min(1).max(20),pmTemplates:z.array(template).max(20)});
export type MachineDraft=z.infer<typeof draftSchema>;
export type DraftBinding={machineName:string;machineCode:string|null;plantId:string;categoryId:string|null;functionalLocationId:string};
export type DraftPreview={previewId:string;expiresAt:string;machine:MachineDraft;research:NameResearch;groundedAnswer?:LiveGroundedAnswer};
export const previewLifetimeMs=30*60*1000;
const idx=z.number().int().min(-10000).max(10000);
const editPart=z.object({index:idx,name});
const editComponent=z.object({index:idx,name,parts:z.array(editPart).max(12)});
const editAssembly=z.object({index:idx,name,components:z.array(editComponent).min(1).max(40)});
const editSchema=z.object({assemblies:z.array(editAssembly).min(1).max(20),includePm:z.boolean(),identity:z.object({manufacturer:z.string().trim().max(200),model:z.string().trim().max(200)}).optional()});
export type DraftSelection=z.infer<typeof editSchema>;
export function normalizeMachineDraft(raw:unknown,research:NameResearch):MachineDraft{
 const draft=draftSchema.parse(raw);if(draft.subsystems.reduce((sum,a)=>sum+a.components.length,0)>250)throw Error('Too many proposed components');
 const count=research.status==='complete'?research.candidates.length:0;
 const clean=(r:number[]|undefined)=>[...new Set(r||[])].filter(n=>n<=count);
 for(const a of draft.subsystems){a.sourceRefs=clean(a.sourceRefs);a.draftOrigin='ai_suggestion';for(const c of a.components){c.sourceRefs=clean(c.sourceRefs);c.draftOrigin='ai_suggestion';for(const p of c.spareParts){p.sourceRefs=clean(p.sourceRefs);p.draftOrigin='ai_suggestion';}}}
 return draft;
}
export function initialDraftSelection(d:MachineDraft):DraftSelection{
 return {includePm:true,identity:{manufacturer:d.manufacturer,model:d.model},assemblies:d.subsystems.map((a,i)=>({index:i,name:a.name,components:a.components.map((c,j)=>({index:j,name:c.name,parts:c.spareParts.map((p,k)=>({index:k,name:p.name}))}))}))};
}
export function sameDraftBinding(a:DraftBinding,b:DraftBinding){
 return a.machineName===b.machineName&&a.machineCode===b.machineCode&&a.plantId===b.plantId&&a.categoryId===b.categoryId&&a.functionalLocationId===b.functionalLocationId;
}
export function applyDraftSelection(draft:MachineDraft,raw:unknown):MachineDraft{
 const edit=editSchema.parse(raw),original=initialDraftSelection(draft);
 if(edit.assemblies.reduce((sum,a)=>sum+a.components.length,0)>250)throw Error('Too many reviewed components');
 const identity=edit.identity||original.identity!;
 const identityChanged=identity.manufacturer!==draft.manufacturer||identity.model!==draft.model;
 function get<T>(rows:T[],i:number,seen:Set<number>):T|undefined{
  if(seen.has(i)||(i>=0&&!rows[i]))throw Error('Invalid or duplicate hierarchy selection');
  seen.add(i);return i<0?undefined:rows[i];
 }
 const seenA=new Set<number>();
 const subsystems:MachineDraft['subsystems']=edit.assemblies.map(a=>{
  const old=get(draft.subsystems,a.index,seenA),seenC=new Set<number>();
  const assemblyChanged=identityChanged||!old||a.name!==old.name;
  return {name:a.name,description:assemblyChanged?'Reviewed assembly proposal; technical details require confirmation.':old!.description,criticality:assemblyChanged?'medium':old!.criticality,sourceRefs:assemblyChanged?[]:old!.sourceRefs,draftOrigin:assemblyChanged?'reviewer_proposal':'ai_suggestion',components:a.components.map(c=>{
   const prev=get(old?.components||[],c.index,seenC),seenP=new Set<number>();
   const componentChanged=assemblyChanged||!prev||c.name!==prev.name;
   return {name:c.name,description:componentChanged?'Reviewed component proposal; technical details require confirmation.':prev!.description,criticality:componentChanged?'medium':prev!.criticality,specification:componentChanged?{}:prev!.specification,sourceRefs:componentChanged?[]:prev!.sourceRefs,draftOrigin:componentChanged?'reviewer_proposal':'ai_suggestion',spareParts:c.parts.map(p=>{
    const item=get(prev?.spareParts||[],p.index,seenP),changed=componentChanged||!item||p.name!==item.name;
    return changed?{name:p.name,code:'',category:'spare_part',unit:'each',unitCost:0,minStock:0,maxStock:0,supplier:'',specification:{},sourceRefs:[],draftOrigin:'reviewer_proposal'}:{...item!,name:p.name,draftOrigin:'ai_suggestion'};
   })};
  })};
 });
 const unchanged=!identityChanged&&JSON.stringify(original.assemblies)===JSON.stringify(edit.assemblies);
 return {...draft,...identity,...(identityChanged?{description:'Reviewed machine identity candidate; exact installed configuration remains unverified.',specification:{},purchaseCost:0,expectedLifeYears:0,criticality:'medium' as const}:{}),subsystems,pmTemplates:edit.includePm&&unchanged?draft.pmTemplates:[]};
}
