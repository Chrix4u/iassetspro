/** Operational target is distinct from replacement/diagnostic evidence. */
export const PM_PART_REQUIRED = 'Preventive maintenance must target a registered, commissioned, non-decommissioned part of the selected asset. Whole machines, assemblies, subassemblies, components and instruments are not PM work-order targets.';
export function isPreventiveWorkOrder(type:unknown):boolean {return typeof type==='string'&&type.trim().toLowerCase()==='preventive';}
export function isRepairWorkOrder(type:unknown):boolean {return type===undefined||type===null||['breakdown','corrective','emergency'].includes(String(type).trim().toLowerCase());}
export function hasPartTarget(body:Record<string,unknown>):boolean {return ['componentId','partId','targetComponentId','targetPartId'].some(k=>body[k]!==undefined&&body[k]!==null&&body[k]!=='');}
export type PmTargetRecord={id:string;assetId:string|null;componentType:string;lifecycleStatus?:string|null};
export function isPmPartTarget(assetId:string|null|undefined,part:PmTargetRecord|null|undefined):boolean {return Boolean(assetId&&part&&part.assetId===assetId&&part.componentType==='part'&&!['decommissioned','uncommissioned'].includes(part.lifecycleStatus||''));}
export class MaintenanceTargetError extends Error {constructor(message:string){super(message);this.name='MaintenanceTargetError';}}
export function assertPmPartTarget(assetId:string|null|undefined,part:PmTargetRecord|null|undefined){if(!isPmPartTarget(assetId,part))throw new MaintenanceTargetError(PM_PART_REQUIRED);}

export type MaintenanceWorkTarget = {
  kind: 'asset'|'part';
  status: 'registered'|'manual'|'review_required'|'unavailable';
  label: string;
  partId?: string;
  partCode?: string;
};
type WorkTargetLink = {componentRegistry?: (PmTargetRecord & {name:string;componentCode:string})|null};
export function maintenanceWorkTarget(
  wo:{type:string;assetId?:string|null;assetName?:string|null;workOrderComponents?:WorkTargetLink[]|null},
  technicalRegistryAvailable=true,
):MaintenanceWorkTarget {
  if(!isPreventiveWorkOrder(wo.type))return {
    kind:'asset',
    status:wo.assetId?'registered':wo.assetName?'manual':'review_required',
    label:wo.assetName?.trim()|| (wo.assetId?'Registered asset':'Asset not recorded'),
  };
  if(!technicalRegistryAvailable)return {kind:'part',status:'unavailable',label:'Part details unavailable'};
  const links=wo.workOrderComponents||[];
  const part=links.length===1?links[0].componentRegistry:null;
  if(!part||!isPmPartTarget(wo.assetId,part))return {kind:'part',status:'review_required',label:'Legacy PM target — review required'};
  return {kind:'part',status:'registered',label:[part.componentCode,part.name].filter(Boolean).join(' · '),partId:part.id,partCode:part.componentCode};
}

/** Do not interrupt execution or rework already begun under historical rules. */
export function requiresVerifiedPartBeforeStart(wo:{type?:string|null;status?:string|null;actualStart?:Date|string|null;timeLogs?:{action:string}[]|null}):boolean {
 return isPreventiveWorkOrder(wo.type)&&!wo.actualStart&&!wo.timeLogs?.some(l=>['start','resume'].includes(l.action))&&!['in_progress','completed','verified','closed','cancelled'].includes(wo.status||'');
}
