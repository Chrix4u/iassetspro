import {z} from 'zod';
import type {NameResearch} from './name-first-research';
const name=z.string().trim().min(1).max(200),text=z.string().max(4000),num=z.number().finite().min(0).max(1e12),crit=z.enum(['critical','high','medium','low']);
const spec=z.record(z.string().max(120),z.union([z.string().max(1000),z.number().finite(),z.boolean()])).refine(x=>Object.keys(x).length<=60);
const refs=z.array(z.number().int().min(1).max(12)).max(12).optional();
const part=z.object({name,code:text,category:z.enum(['spare_part','consumable','tool']),unit:name,unitCost:num,minStock:num,maxStock:num,supplier:text,specification:spec,sourceRefs:refs});
const component=z.object({name,description:text,criticality:crit,specification:spec,spareParts:z.array(part).max(12),sourceRefs:refs});
const assembly=z.object({name,description:text,criticality:crit,components:z.array(component).min(1).max(40),sourceRefs:refs});
const task=z.object({description:text,taskType:z.enum(['check','inspect','measure','lubricate','replace','record']),estimatedMinutes:num,requiredParts:z.array(z.object({partName:name,quantity:num,unit:name})).max(20)});
const template=z.object({title:name,type:z.enum(['inspection','preventive','predictive']),category:name,frequencyType:z.enum(['daily','weekly','monthly','quarterly','semiannual','annual']),estimatedDuration:num,priority:crit,tasks:z.array(task).max(30)});
const draftSchema=z.object({name,description:text,manufacturer:z.string().max(200),model:z.string().max(200),specification:spec,criticality:crit,purchaseCost:num,expectedLifeYears:num,subsystems:z.array(assembly).min(1).max(20),pmTemplates:z.array(template).max(20)});
export type MachineDraft=z.infer<typeof draftSchema>;
export type DraftBinding={machineName:string;machineCode:string|null;plantId:string;categoryId:string|null;functionalLocationId:string};
export type DraftPreview={previewId:string;expiresAt:string;machine:MachineDraft;research:NameResearch};
export const previewLifetimeMs=30*60*1000;
const idx=z.number().int().min(0);
const editPart=z.object({index:idx,name});
const editComponent=z.object({index:idx,name,parts:z.array(editPart).max(12)});
const editAssembly=z.object({index:idx,name,components:z.array(editComponent).min(1).max(40)});
const editSchema=z.object({assemblies:z.array(editAssembly).min(1).max(20),includePm:z.boolean()});
export type DraftSelection=z.infer<typeof editSchema>;
export function normalizeMachineDraft(raw:unknown,research:NameResearch):MachineDraft{
 const draft=draftSchema.parse(raw);if(draft.subsystems.reduce((sum,a)=>sum+a.components.length,0)>250)throw Error('Too many proposed components');
 const count=research.status==='complete'?research.candidates.length:0;
 const clean=(r:number[]|undefined)=>[...new Set(r||[])].filter(n=>n<=count);
 for(const a of draft.subsystems){a.sourceRefs=clean(a.sourceRefs);for(const c of a.components){c.sourceRefs=clean(c.sourceRefs);for(const p of c.spareParts)p.sourceRefs=clean(p.sourceRefs);}}
 return draft;
}
export function initialDraftSelection(d:MachineDraft):DraftSelection{
 return {includePm:true,assemblies:d.subsystems.map((a,i)=>({index:i,name:a.name,components:a.components.map((c,j)=>({index:j,name:c.name,parts:c.spareParts.map((p,k)=>({index:k,name:p.name}))}))}))};
}
export function sameDraftBinding(a:DraftBinding,b:DraftBinding){
 return a.machineName===b.machineName&&a.machineCode===b.machineCode&&a.plantId===b.plantId&&a.categoryId===b.categoryId&&a.functionalLocationId===b.functionalLocationId;
}
export function applyDraftSelection(draft:MachineDraft,raw:unknown):MachineDraft{
 const edit=editSchema.parse(raw),original=initialDraftSelection(draft);
 function get<T>(rows:T[],i:number,seen:Set<number>){if(seen.has(i)||!rows[i])throw Error('Invalid or duplicate hierarchy selection');seen.add(i);return rows[i];}
 const seenA=new Set<number>();
 const subsystems=edit.assemblies.map(a=>{const old=get(draft.subsystems,a.index,seenA),seenC=new Set<number>();return {...old,name:a.name,sourceRefs:a.name===old.name?old.sourceRefs:[],components:a.components.map(c=>{const prev=get(old.components,c.index,seenC),seenP=new Set<number>();return {...prev,name:c.name,sourceRefs:c.name===prev.name?prev.sourceRefs:[],spareParts:c.parts.map(p=>{const item=get(prev.spareParts,p.index,seenP);return {...item,name:p.name,sourceRefs:p.name===item.name?item.sourceRefs:[]};})};})};});
 return {...draft,subsystems,pmTemplates:edit.includePm&&JSON.stringify(original.assemblies)===JSON.stringify(edit.assemblies)?draft.pmTemplates:[]};
}
