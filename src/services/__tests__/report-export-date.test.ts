import { describe,it,expect } from 'vitest';
import * as XLSX from 'xlsx';
import { formatDate,createStandardWorkbook,addDataSheet,generateXlsxBuffer } from '../reportExportXlsx.service';
describe('Excel date export',()=>{
  it('encodes UTC dates as valid Excel serials',()=>{
    expect(formatDate('1970-01-01T00:00:00Z')).toBe(25569);
    expect(formatDate(null)).toBe('');
    expect(formatDate('invalid')).toBe('invalid');
    const wb=createStandardWorkbook({reportName:'Test cost report',generatedBy:'UAT'});
    addDataSheet(wb,'Costs',[{key:'day',header:'Date',format:'date'},{key:'time',header:'Timestamp',format:'datetime'}],[{day:'2025-03-03T00:00:00Z',time:'2025-03-03T12:00:00Z'}]);
    const read=XLSX.read(generateXlsxBuffer(wb),{type:'buffer'});
    const sheet=read.Sheets.Costs;
    expect(sheet.A2.t).toBe('n');expect(sheet.B2.v-sheet.A2.v).toBe(0.5);
  });
});
