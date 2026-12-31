import { describe, expect, it } from 'vitest';
import { ACTION_LIST_PARAMETER_PRESETS, actionListAcceptance, actionListLimitJson, actionListLimitsMatch, parseActionListParameters } from '@/lib/pm-action-list-parameters';
describe('Action List parameter definitions', () => {
  it('provides four sensible starting categories without supplying fake machine thresholds', () => {
    expect(ACTION_LIST_PARAMETER_PRESETS.map(x => x.key)).toEqual(['temperature','vibration','sound','corrosion']);
    expect(ACTION_LIST_PARAMETER_PRESETS.every(x => !('max' in x))).toBe(true);
  });
  it('requires real approved maximum limits for instrument checks', () => {
    const item = {key:'temperature',name:'Temperature',method:'measurement',unit:'°C',min:null,max:75};
    expect(parseActionListParameters([item])[0].max).toBe(75);
    expect(() => parseActionListParameters([{ ...item, max:null }])).toThrow(/approved/);
    expect(() => parseActionListParameters([{ ...item, max:'abc' }])).toThrow(/finite/);
    expect(() => parseActionListParameters([{ ...item, min:90 }])).toThrow(/minimum/);
    expect(JSON.parse(actionListLimitJson(parseActionListParameters([item])[0]))).toEqual({ min:null,max:75,unit:'°C' });
  });
  it('treats whitespace-only limits as absent, not approved zero values', () => {
    const item = {key:'temperature',name:'Temperature',method:'measurement',unit:'°C',min:' \t ',max:75,warningMin:'  '};
    expect(parseActionListParameters([item])[0]).toMatchObject({min:null,max:75});
    expect(parseActionListParameters([item])[0]).not.toHaveProperty('warningMin');
    expect(() => parseActionListParameters([{...item,max:' \n '}])).toThrow(/approved/);
    expect(parseActionListParameters([{...item,min:'0',max:' 7.5e1 ',warningMin:' 0 '}])[0])
      .toMatchObject({min:0,max:75,warningMin:0});
  });
  it.each(['0x50','0b101','0o10','1_000','1,5','Infinity','1e309','1e-999','-1e-999'])
  ('rejects invalid or unrepresentable decimal thresholds: %s', (max) => {
    const item = {key:'temperature',name:'Temperature',method:'measurement',unit:'°C',min:null,max};
    expect(() => parseActionListParameters([item])).toThrow(/finite/);
  });
  it('reuses equivalent complete JSON limits without treating added metadata or changed types as identical', () => {
    const parameter = parseActionListParameters([{key:'temperature',name:'Temperature',method:'measurement',unit:'°C',min:null,max:85}])[0];
    expect(actionListLimitsMatch(' { "unit": "°C", "max": 85, "min": null } ', parameter)).toBe(true);
    for (const range of [null,'bad','{}','{"min":null,"max":"85","unit":"°C"}',
      '{"min":null,"max":84,"unit":"°C"}','{"min":null,"max":85,"unit":"°C","source":"OEM"}']) {
      expect(actionListLimitsMatch(range, parameter)).toBe(false);
    }
  });
  it('requires documented acceptance criteria for corrosion and other visual checks', () => {
    const item={key:'corrosion',name:'Corrosion',method:'visual',unit:'',min:null,max:null,acceptance:'No visible pitting'};
    expect(actionListAcceptance(actionListLimitJson(parseActionListParameters([item])[0]))).toBe('No visible pitting');
    expect(() => parseActionListParameters([{...item,acceptance:''}])).toThrow(/acceptable visual/);
    expect(() => parseActionListParameters([{...item,max:4}])).toThrow(/not numeric/);
  });
  it('rejects duplicate parameter keys and unsupported inspection methods', () => {
    const item={key:'temperature',name:'Temperature',method:'measurement',unit:'°C',min:null,max:80};
    expect(() => parseActionListParameters([item,item])).toThrow(/only once/);
    expect(() => parseActionListParameters([{...item,method:'event'}])).toThrow(/Visual or Instrument/);
  });
});
