import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { productionMachineWhere, isProductionMachine } from '../production-machine-scope';
describe('consistent production machine selection', () => {
  const machine = { parentId: null, isActive: true, status: 'active' };
  it('excludes components and inactive or retired machines', () => {
    expect(isProductionMachine(machine)).toBe(true);
    expect(isProductionMachine({...machine,parentId:'parent'})).toBe(false);
    expect(isProductionMachine({...machine,isActive:false})).toBe(false);
    for (const status of ['disposed','decommissioned']) expect(isProductionMachine({...machine,status})).toBe(false);
    expect(productionMachineWhere).toEqual({parentId:null,isActive:true,status:{notIn:['decommissioned','disposed']}});
  });
  it('uses the same scope in the register, analytics, workbook and report', () => {
    for (const route of ['weekly','analytics','weekly/excel','weekly/report']) {
      expect(readFileSync('src/app/api/production-records/'+route+'/route.ts','utf8')).toContain('...productionMachineWhere');
    }
    expect(readFileSync('src/app/api/production-records/weekly/excel/route.ts','utf8')).toContain('...productionMachineWhere, assetTag: { in: tags }');
    expect(readFileSync('src/services/weeklyRecordWrite.service.ts','utf8')).toContain('!isProductionMachine(asset)');
  });
});
