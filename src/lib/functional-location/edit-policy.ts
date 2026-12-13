import {normalizeLocationCode,normalizeCodeSegment,buildLocationCode,type LocationCodeMode} from './location-code';
export class LocationEditError extends Error {
 constructor(message:string,public status=400){super(message);this.name='LocationEditError';}
}
const fail=(message:string,status=400):never=>{throw new LocationEditError(message,status);};
function record(raw:unknown,keys:string[]){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('Invalid edit');
 const v=raw as Record<string,unknown>;
 if(Object.keys(v).some(k=>!keys.includes(k)))return fail('Unsupported edit field');
 return v;
}
function text(v:unknown,label:string,max:number,required=false){
 if(typeof v!=='string'||v.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v))return fail(label+' is invalid');
 const s=v.trim();if(required&&!s)return fail(label+' is required');return s;
}
function revision(v:unknown){
 if(typeof v!=='string'||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)return fail('Reload the record before editing');
 return v;
}
export function parseHierarchyEdit(raw:unknown){
 const v=record(raw,['updatedAt','name','description','levels']);
 if(!Array.isArray(v.levels)||!v.levels.length||v.levels.length>100)return fail('Existing hierarchy levels are required');
 const seen=new Set<string>();
 const levels=v.levels.map((x:unknown)=>{
  const l=record(x,['id','label','description']);
  const id=text(l.id,'Level ID',128,true);if(seen.has(id))return fail('Duplicate hierarchy level');seen.add(id);
  return {id,label:text(l.label,'Level label',160,true),description:text(l.description??'','Level description',4000)||null};
 });
 return {updatedAt:revision(v.updatedAt),name:text(v.name,'Hierarchy name',160,true),description:text(v.description??'','Description',4000)||null,levels};
}
export function parseLocationEdit(raw:unknown){
 const v=record(raw,['updatedAt','name','description','locationCode','codeSegment']);
 return {updatedAt:revision(v.updatedAt),name:text(v.name,'Location name',160,true),description:text(v.description??'','Description',4000)||null,
  ...(Object.hasOwn(v,'locationCode')?{locationCode:text(v.locationCode,'Location Code',256,true)}:{}),
  ...(Object.hasOwn(v,'codeSegment')?{codeSegment:text(v.codeSegment??'','Code segment',128)}:{})};
}
export function resolveEditedLocationCode(input:ReturnType<typeof parseLocationEdit>,current:{locationCode:string;codeSegment:string|null},system:{codeMode:string;codeSeparator:string;allowCodeOverride:boolean},parentCode:string|null,prefix:string|null,linked:boolean){
 const segment=input.codeSegment===undefined?current.codeSegment:input.codeSegment?normalizeCodeSegment(input.codeSegment):null;
 const manual=input.locationCode===undefined?undefined:normalizeLocationCode(input.locationCode);
 if(manual!==undefined&&(system.codeMode==='generated'||system.codeMode==='mixed'&&!system.allowCodeOverride))return fail('Manual Location Code override is not allowed');
 if(input.codeSegment!==undefined&&system.codeMode==='manual')return fail('Manual hierarchy does not use code segments');
 const changedSegment=segment!==current.codeSegment;
 const next=manual!==undefined?manual:changedSegment?buildLocationCode({mode:system.codeMode as LocationCodeMode,separator:system.codeSeparator,parentCode,prefix,segment,allowOverride:system.allowCodeOverride}):current.locationCode;
 if(next.length>256)return fail('Location Code is too long');
 if(linked&&(changedSegment||next!==current.locationCode))return fail('Codes are protected when a location has children or assignment history. Use a reviewed recoding operation.',409);
 return {locationCode:next,codeSegment:segment};
}
