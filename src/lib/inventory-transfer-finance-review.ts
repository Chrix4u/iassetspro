import { reject } from '@/lib/inventory-relocation';
export type ReviewItem={id:string;plantId:string;itemCode:string;unitOfMeasure:string;unitCost:number|null;currentStock:number;category:string;supplierPartNumber:string|null;isActive:boolean};
export function previewTransferCost(source:ReviewItem,dest:ReviewItem,quantity:number){
 if(source.id===dest.id||source.plantId===dest.plantId||!source.isActive||!dest.isActive)return reject(409,'Choose active items from different plants');
 if(source.unitOfMeasure!==dest.unitOfMeasure||source.category!==dest.category||(source.supplierPartNumber&&dest.supplierPartNumber&&source.supplierPartNumber.trim().toLowerCase()!==dest.supplierPartNumber.trim().toLowerCase()))return reject(409,'Reconcile physical item identity, category and unit');
 const a=source.unitCost,b=dest.unitCost;
 if(a===null||b===null||!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<0||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(source.currentStock)||!Number.isFinite(dest.currentStock)||source.currentStock<quantity||dest.currentStock<0)return reject(409,'Valid recorded quantities and finite nonnegative unit costs required');
 const sourceValue=a*quantity,destinationAtExistingCost=b*quantity,variance=destinationAtExistingCost-sourceValue;
 if(![sourceValue,destinationAtExistingCost,variance].every(Number.isFinite))return reject(409,'Valuation precision unsupported');
 return {quantity,unit:source.unitOfMeasure,sourceUnitCost:a,destinationUnitCost:b,sourceValue,destinationAtExistingCost,variance,equalCost:a===b,currency:null,postingPermitted:false,policyRequired:a!==b,notice:'Read-only comparison of recorded costs. Currency, entity boundaries and accounting treatment are not verified. Not a valuation approval or ledger posting.'};
}
export function transferEvidenceLeg(action:string,quantity:number,unitCost:number){
 const value=quantity*unitCost;
 if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(unitCost)||unitCost<0||!Number.isFinite(value))return reject(409,'Invalid recorded movement valuation');
 switch(action){
  case 'dispatch':return {sourceDelta:-value,transitDelta:value,destinationDelta:0,lossDelta:0};
  case 'receipt':return {sourceDelta:0,transitDelta:-value,destinationDelta:value,lossDelta:0};
  case 'return':return {sourceDelta:value,transitDelta:-value,destinationDelta:0,lossDelta:0};
  case 'writeoff':return {sourceDelta:0,transitDelta:-value,destinationDelta:0,lossDelta:value};
  case 'report':case 'recover':return {sourceDelta:0,transitDelta:0,destinationDelta:0,lossDelta:0};
  default:return reject(409,'Unrecognized recorded custody action');
 }
}
