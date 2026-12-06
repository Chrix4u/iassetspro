import { isControlPlaneCoreModule, pickEffectiveCompanyModule, type SystemModuleState } from './module-access';
import { REPAIRS_PILOT_MODULES } from './installation-profile';

export type VendorCustomer = { id: string; companyId: string; database: string; hostname: string; environment: 'production' | 'staging'; profile: 'full' | 'repairs-pilot' };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const identifier = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,63}$/.test(v);
const hostname = (v: unknown): v is string => typeof v === 'string' && v.length <= 253 && v.includes('.') && v.split('.').every(s => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s));
export function parseVendorRegistry(input: unknown): VendorCustomer[] {
  if (!object(input) || Object.keys(input).some(k => !['version','customers'].includes(k)) || input.version !== 1 || !Array.isArray(input.customers) || input.customers.length > 1000) throw new Error('Invalid vendor registry');
  const ids = new Set<string>(); const hosts = new Set<string>(); const databases = new Set<string>();
  return input.customers.map((row: unknown): VendorCustomer => {
    if (!object(row) || Object.keys(row).some(k => !['id','companyId','database','hostname','environment','profile'].includes(k)) || !identifier(row.id) || !identifier(row.companyId) || !identifier(row.database) || !hostname(row.hostname) || (row.environment !== 'production' && row.environment !== 'staging') || (row.profile !== 'full' && row.profile !== 'repairs-pilot')) throw new Error('Invalid registry customer');
    // One unique database name per installation is the conservative initial deployment policy.
    if (ids.has(row.id) || hosts.has(row.hostname) || databases.has(row.database)) throw new Error('Duplicate customer identifier, hostname or database');
    ids.add(row.id); hosts.add(row.hostname); databases.add(row.database);
    return {id:row.id,companyId:row.companyId,database:row.database,hostname:row.hostname,environment:row.environment,profile:row.profile};
  }).sort((a,b)=>a.id.localeCompare(b.id));
}
export function summarizeVendorModules(customer: VendorCustomer, rows: SystemModuleState[], now: Date) {
  return rows.map(row=>{
    const local = row.companyModules.filter(r=>r.companyId===null || r.companyId==='__default__');
    const ambiguous = local.length>1 || local.length!==row.companyModules.length;
    const core = isControlPlaneCoreModule(row.code);
    const allowed = customer.profile==='full' || REPAIRS_PILOT_MODULES.has(row.code);
    const authorized = core || row.isSystemLicensed && (!row.validFrom || row.validFrom<=now) && (!row.validUntil || row.validUntil>=now);
    const company = pickEffectiveCompanyModule(local);
    const licensed = allowed && (core || !ambiguous && authorized && company?.isActive===true && !!company.licensedAt);
    const operational = licensed && (core || company?.isEnabled===true);
    return {code:row.code,core,allowed,vendorAuthorized:authorized,licensed,operational,requiresReview:ambiguous,validFrom:row.validFrom,validUntil:row.validUntil};
  }).sort((a,b)=>a.code.localeCompare(b.code));
}
