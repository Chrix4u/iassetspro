import { describe, expect, it, vi } from 'vitest';
import { parseModuleRenewalRequest, buildRenewalRequestItems } from '../module-renewal-request';

const start = new Date('2026-01-01T00:00:00Z');
const expiry = new Date('2027-01-07T00:00:00Z');
const mod = (id: string, code: string, overrides = {}) => ({
  id, code, isSystemLicensed: true, isCore: false, validFrom: start, validUntil: expiry,
  companyModules: [{companyId:'__default__', isActive:true, isEnabled:true, licensedAt:start}],
  ...overrides,
});

describe('client renewal request', () => {
  it('validates exact bulk intent without accepting a customer price or expiry override', () => {
    expect(parseModuleRenewalRequest({moduleIds:['two','one'], months:12, requestId:'d2f99f10-c390-489d-a089-cb3195e5f211'}))
      .toEqual({moduleIds:['one','two'],months:12,requestId:'d2f99f10-c390-489d-a089-cb3195e5f211'});
    for (const input of [
      {moduleIds:[],months:12}, {moduleIds:['one','one'],months:12}, {moduleIds:['one'],months:0},
      {moduleIds:['one'],months:13},{moduleIds:['one'],months:1,price:1},{moduleIds:['one'],months:1,validUntil:'2099-01-01'},
    ]) expect(()=>parseModuleRenewalRequest({...input,requestId:'d2f99f10-c390-489d-a089-cb3195e5f211'})).toThrow();
  });
  it('records only exact selected dated assigned modules including expired entitlements', () => {
    const selected=buildRenewalRequestItems(['a','b'],[mod('a','repairs'),mod('b','assets',{validUntil:new Date('2026-12-01Z')})]);
    expect(selected).toEqual([
      {moduleId:'a',code:'repairs',validFrom:start.toISOString(),validUntil:expiry.toISOString()},
      {moduleId:'b',code:'assets',validFrom:start.toISOString(),validUntil:'2026-12-01T00:00:00.000Z'},
    ]);
  });
  it('rejects the whole request if any module is unassigned, undated, core, revoked, missing or ambiguous', () => {
    const good=mod('a','repairs');
    for(const bad of [
      mod('b','core'),mod('b','assets',{isSystemLicensed:false}),mod('b','assets',{validUntil:null}),
      mod('b','assets',{companyModules:[]}),mod('b','assets',{companyModules:[...good.companyModules,...good.companyModules]}),
      mod('b','assets',{companyModules:[{...good.companyModules[0],companyId:'other'}]}),
    ]) expect(()=>buildRenewalRequestItems(['a','b'],[good,bad])).toThrow();
    expect(()=>buildRenewalRequestItems(['a','b'],[good])).toThrow();
  });
  it('never allows hidden PM in the Repairs-only profile', () => {
    vi.stubEnv('IASSETSPRO_DEPLOYMENT_PROFILE','repairs-pilot');
    try { expect(()=>buildRenewalRequestItems(['a'],[mod('a','pm_schedules')])).toThrow(); }
    finally { vi.unstubAllEnvs(); }
  });
});
