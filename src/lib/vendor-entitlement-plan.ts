import { createHash } from 'node:crypto';
import { isControlPlaneCoreModule } from './module-access';

export type VendorChange = { code: string; action: 'grant' | 'revoke'; validFrom: string | null; validUntil: string | null };
export type VendorManifest = { database: string; companyId: string; actorId: string; reference: string; changes: VendorChange[] };
export type VendorModuleRow = {
  id: string; code: string; isSystemLicensed: boolean; validFrom: Date | null; validUntil: Date | null; updatedAt: Date;
  companyModules: { id: string; companyId: string | null; isActive: boolean; isEnabled: boolean; licensedAt: Date | null; updatedAt: Date }[];
};
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const fields = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v);
const date = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
export function parseVendorManifest(value: unknown): VendorManifest {
  if (!object(value) || !fields(value, ['database','companyId','actorId','reference','changes']) || !id(value.database) || !id(value.companyId) || !id(value.actorId) || !id(value.reference) || !Array.isArray(value.changes) || !value.changes.length || value.changes.length > 100) throw new Error('Invalid vendor manifest');
  const seen = new Set<string>();
  const changes = value.changes.map((c: unknown): VendorChange => {
    if (!object(c) || !fields(c,['code','action','validFrom','validUntil']) || typeof c.code !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(c.code) || isControlPlaneCoreModule(c.code) || seen.has(c.code)) throw new Error('Invalid, duplicate or core module');
    seen.add(c.code);
    if (c.action === 'revoke' && c.validFrom === undefined && c.validUntil === undefined) return {code:c.code, action:'revoke',validFrom:null,validUntil:null};
    if (c.action !== 'grant' || !date(c.validFrom) || !date(c.validUntil) || c.validFrom >= c.validUntil) throw new Error('Grant requires ordered UTC validity dates; revocation accepts no dates');
    return {code:c.code,action:'grant',validFrom:c.validFrom,validUntil:c.validUntil};
  }).sort((a,b)=>a.code.localeCompare(b.code));
  return {database:value.database,companyId:value.companyId,actorId:value.actorId,reference:value.reference,changes};
}
export function buildVendorPlan(manifest: VendorManifest, rows: VendorModuleRow[], now: Date) {
  const entries = manifest.changes.map(change => {
    const row = rows.find(r=>r.code===change.code);
    if (!row) throw new Error('Unknown module: '+change.code);
    const local = row.companyModules.filter(r=>r.companyId===null || r.companyId==='__default__');
    if (local.length>1 || row.companyModules.some(r=>r.companyId!==null && r.companyId!=='__default__')) throw new Error('Ambiguous or foreign company records: '+change.code);
    const wasValid = row.isSystemLicensed && (!row.validFrom || row.validFrom<=now) && (!row.validUntil || row.validUntil>=now);
    const grant = change.action==='grant';
    const next = {isSystemLicensed:grant,validFrom:change.validFrom,validUntil:change.validUntil};
    if (grant && new Date(change.validUntil!)<=now) throw new Error('Cannot grant an expired license: '+change.code);
    const remainsValid = grant && new Date(change.validFrom!)<=now;
    // Expiry, revocation and future grants never silently resurrect activation.
    const alreadyLicensed = local[0]?.isActive===true && !!local[0]?.licensedAt;
    const resetCompany = !wasValid || !remainsValid || !alreadyLicensed;
    // Digest binds owner-only company licensing semantics; new grants create an
    // inactive company entitlement, never implicitly activate it.
    const companyLicense = grant ? (alreadyLicensed && !resetCompany ? 'preserve' : 'grant') : 'revoke';
    const before = {isSystemLicensed:row.isSystemLicensed,validFrom:row.validFrom,validUntil:row.validUntil,updatedAt:row.updatedAt,companyModules:local};
    return {id:row.id,code:row.code,before,next,resetCompany,companyLicense};
  });
  const plan = {manifest,entries};
  return { ...plan, digest:createHash('sha256').update(JSON.stringify(plan)).digest('hex') };
}
