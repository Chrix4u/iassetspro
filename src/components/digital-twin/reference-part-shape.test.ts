import {describe,it,expect} from 'vitest';
import {partSymbol} from './reference-part-shape';
describe('generic part symbol selection',()=>{
 it.each([['Circulation fan','fan'],['Fan motor','motor'],['Ball bearing','bearing'],['Guide roller','roller'],['PLC cabinet','cabinet'],['Temperature sensor','sensor'],['Conveyor chain','chain'],['Stenter heating chamber','heater'],['Unknown assembly','unknown'],['MOTOR mounting','motor']])('maps %s to %s without OEM claims',(name,expected)=>expect(partSymbol(name)).toBe(expected));
});
