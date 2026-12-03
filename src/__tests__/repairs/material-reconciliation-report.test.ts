import {describe,it,expect} from 'vitest';
import {materialReportFacts,summarizeMaterialReport,type MaterialReportRecord} from '@/lib/material-reconciliation-report';
const row=(overrides:Partial<MaterialReportRecord>={}):MaterialReportRecord=>({
  itemName:'Bearing',unit:'each',status:'issued',quantityRequested:5,quantityIssued:5,quantityReturned:0,
  consumedQty:null,wastedQty:null,unitCost:10,plantId:'a',workOrder:{plantId:'a'},item:{plantId:'a'},...overrides,
});
describe('material reconciliation reporting facts',()=>{
  it('never treats approval or picked stock as physical issue or return',()=>{
    const r=row({status:'picking',quantityIssued:0});
    expect(materialReportFacts(r)).toMatchObject({issuedQty:0,returnedQty:0,outstandingQty:0,totalCost:0,isReconciled:false});
    expect(summarizeMaterialReport([r]).summary).toMatchObject({totalIssued:0,totalReturned:0,unissuedCount:1,issuedCount:0});
  });
  it('distinguishes outstanding custody from actual recorded returns',()=>{
    expect(materialReportFacts(row({quantityReturned:1,consumedQty:2}))).toMatchObject({returnedQty:1,outstandingQty:2,reconciliationRate:60,isReconciled:false});
    expect(materialReportFacts(row({status:'closed',quantityReturned:1,consumedQty:3,wastedQty:1}))).toMatchObject({outstandingQty:0,reconciliationRate:100,isReconciled:true});
  });
  it('uses actual row unit costs for return value, not an average across materials',()=>{
    const r=summarizeMaterialReport([row({quantityReturned:2,unitCost:10}),row({quantityReturned:1,unitCost:100}),row({quantityReturned:1,unitCost:null})]);
    expect(r.summary).toMatchObject({totalReturned:4,recordedReturnValue:120,missingCostCount:1});
  });
  it('does not aggregate quantities or quantity rates across different units',()=>{
    const r=summarizeMaterialReport([row(),row({unit:'kg',quantityIssued:3})]);
    expect(r.summary).toMatchObject({mixedUnits:true,totalIssued:null,overallReconciliationRate:null});
    expect(r.unitBreakdown).toEqual(expect.arrayContaining([expect.objectContaining({unit:'each',totalIssued:5}),expect.objectContaining({unit:'kg',totalIssued:3})]));
    expect(r.itemBreakdown).toHaveLength(2);
  });
  it('excludes mismatched plant and impossible closed records from aggregates',()=>{
    const foreign=row({item:{plantId:'b'}}),bad=row({status:'closed',consumedQty:1});
    expect(materialReportFacts(foreign)).toMatchObject({scopeConflict:true,reviewReason:'Plant ownership requires review',isReconciled:false});
    expect(materialReportFacts(bad)).toMatchObject({reviewReason:'Recorded custody quantities require review',isReconciled:false});
    expect(summarizeMaterialReport([row(),foreign,bad]).summary).toMatchObject({excludedForReview:2,totalIssued:5,totalCost:50});
  });
});
