/** Read-only report facts. Approval/reservation is never physical issue;
 * an unaccounted quantity is never a return or available stock. */
export type MaterialReportRecord = {
  itemName:string;unit:string;status:string;quantityRequested:number;quantityIssued:number;
  quantityReturned:number;consumedQty:number|null;wastedQty:number|null;unitCost:number|null;
  plantId:string|null;workOrder:{plantId:string|null};item:{plantId:string|null}|null;
};
const EPSILON=0.001;
const pct=(n:number,d:number)=>d>0?Number((100*n/d).toFixed(1)):null;
const money=(v:number)=>Number(v.toFixed(2));
export function materialReportFacts(r:MaterialReportRecord){
  const issuedQty=r.quantityIssued,returnedQty=r.quantityReturned,consumedQty=r.consumedQty??0,wastedQty=r.wastedQty??0;
  const accounted=consumedQty+wastedQty+returnedQty;
  const scopeConflict=!r.workOrder.plantId||
    Boolean(r.plantId&&r.plantId!==r.workOrder.plantId)||
    Boolean(r.item&&r.item.plantId!==r.workOrder.plantId);
  const finalStatus=['closed','fully_returned'].includes(r.status);
  const invalidQuantity=[r.quantityRequested,issuedQty,returnedQty,consumedQty,wastedQty].some(v=>!Number.isFinite(v)||v<0)||
    accounted>issuedQty+EPSILON||(finalStatus&&(issuedQty<=0||Math.abs(issuedQty-accounted)>EPSILON))||
    (r.status!=='picking'&&issuedQty<=0)||(r.status==='picking'&&issuedQty>0);
  const reviewReason=scopeConflict?'Plant ownership requires review':invalidQuantity?'Recorded custody quantities require review':null;
  const hasCost=r.unitCost!==null&&Number.isFinite(r.unitCost)&&r.unitCost>=0;
  const cost=hasCost?r.unitCost!:0;
  return {issuedQty,returnedQty,consumedQty,wastedQty,
    outstandingQty:invalidQuantity?null:Math.max(0,issuedQty-accounted),
    reconciliationRate:reviewReason?null:pct(accounted,issuedQty),
    consumptionRate:reviewReason?null:pct(consumedQty,issuedQty),
    wasteRate:reviewReason?null:pct(wastedQty,issuedQty),
    isReconciled:!reviewReason&&finalStatus&&Math.abs(issuedQty-accounted)<=EPSILON,
    reviewReason,scopeConflict,hasCost,
    totalCost:issuedQty*cost,consumedCost:consumedQty*cost,wastedCost:wastedQty*cost,returnedValue:returnedQty*cost,
  };
}
type Totals={totalRequested:number;totalIssued:number;totalConsumed:number;totalWasted:number;totalReturned:number;totalOutstanding:number};
const zero=():Totals=>({totalRequested:0,totalIssued:0,totalConsumed:0,totalWasted:0,totalReturned:0,totalOutstanding:0});
function accumulate(t:Totals,r:MaterialReportRecord,f:ReturnType<typeof materialReportFacts>){
  t.totalRequested+=r.quantityRequested;t.totalIssued+=f.issuedQty;t.totalConsumed+=f.consumedQty;
  t.totalWasted+=f.wastedQty;t.totalReturned+=f.returnedQty;t.totalOutstanding+=f.outstandingQty??0;
}
export function summarizeMaterialReport(records:MaterialReportRecord[]){
  const units=new Map<string,Totals>();
  const items=new Map<string,Totals&{itemName:string;unit:string;totalRequests:number}>();
  let excludedForReview=0,reconciledCount=0,pendingReconciliationCount=0,unissuedCount=0,missingCostCount=0;
  let totalCost=0,totalConsumedCost=0,totalWastedCost=0,recordedReturnValue=0;
  for(const r of records){
    const f=materialReportFacts(r);
    if(f.reviewReason){excludedForReview++;continue;}
    const unit=r.unit.trim()||'Unspecified';
    const t=units.get(unit)??zero();accumulate(t,r,f);units.set(unit,t);
    const key=JSON.stringify([r.itemName,unit]);
    const item=items.get(key)??{...zero(),itemName:r.itemName,unit,totalRequests:0};
    accumulate(item,r,f);item.totalRequests++;items.set(key,item);
    if(f.issuedQty<=0)unissuedCount++;
    else if(f.isReconciled)reconciledCount++;
    else pendingReconciliationCount++;
    if(f.issuedQty>0&&!f.hasCost)missingCostCount++;
    totalCost+=f.totalCost;totalConsumedCost+=f.consumedCost;totalWastedCost+=f.wastedCost;recordedReturnValue+=f.returnedValue;
  }
  const unitBreakdown=[...units.entries()].map(([unit,t])=>({unit,...t,
    reconciliationRate:pct(t.totalConsumed+t.totalWasted+t.totalReturned,t.totalIssued),wasteRate:pct(t.totalWasted,t.totalIssued)}))
    .sort((a,b)=>a.unit.localeCompare(b.unit));
  const mixedUnits=unitBreakdown.length>1;
  const only=unitBreakdown[0]??{...zero(),unit:null,reconciliationRate:null,wasteRate:null};
  const comparableTotals=Object.fromEntries(Object.keys(zero()).map(key=>[key,mixedUnits?null:only[key as keyof Totals]]));
  const issuedCount=reconciledCount+pendingReconciliationCount;
  return {summary:{...comparableTotals,totalRecords:records.length,excludedForReview,unissuedCount,issuedCount,reconciledCount,pendingReconciliationCount,missingCostCount,
      completionRate:pct(reconciledCount,issuedCount)??0,mixedUnits,quantityUnit:mixedUnits?null:only.unit,
      overallReconciliationRate:mixedUnits?null:only.reconciliationRate,overallWasteRate:mixedUnits?null:only.wasteRate,
      totalCost:money(totalCost),totalConsumedCost:money(totalConsumedCost),totalWastedCost:money(totalWastedCost),
      recordedReturnValue:money(recordedReturnValue),savingsFromReturns:money(recordedReturnValue),
    },unitBreakdown,
    itemBreakdown:[...items.values()].map(item=>({...item,wasteRate:pct(item.totalWasted,item.totalIssued)??0}))
      .sort((a,b)=>b.wasteRate-a.wasteRate||a.itemName.localeCompare(b.itemName)).slice(0,20),
  };
}
