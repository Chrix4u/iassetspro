import { installationAllowsModule } from './installation-profile';
import { isControlPlaneCoreModule, type SystemModuleState } from './module-access';

export type ModuleRenewalIntent = { moduleIds: string[]; months: number; requestId: string };
export type ModuleRenewalItem = { moduleId: string; code: string; validFrom: string; validUntil: string };

const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);

/** A customer request expresses intent only, never payment, price or entitlement authorization. */
export function parseModuleRenewalRequest(raw: unknown): ModuleRenewalIntent {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid renewal request');
  const data = raw as Record<string, unknown>;
  if (Object.keys(data).length !== 3 || !Array.isArray(data.moduleIds) ||
      data.moduleIds.length < 1 || data.moduleIds.length > 100 ||
      !data.moduleIds.every(validId) || new Set(data.moduleIds).size !== data.moduleIds.length ||
      typeof data.months !== 'number' || !Number.isInteger(data.months) || data.months < 1 || data.months > 12 ||
      typeof data.requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(data.requestId)) {
    throw new Error('Select eligible modules and a renewal term of 1–12 months');
  }
  return { moduleIds: [...data.moduleIds].sort(), months: data.months, requestId: data.requestId };
}

/** Snapshot current grant data, including expired but still assigned dated licenses. */
export function buildRenewalRequestItems(ids: readonly string[], modules: readonly (SystemModuleState & {id: string})[]): ModuleRenewalItem[] {
  return ids.map(id => {
    const m = modules.find(row => row.id === id);
    if (!m || !installationAllowsModule(m.code) || isControlPlaneCoreModule(m.code) ||
        !m.isSystemLicensed || !m.validFrom || !m.validUntil ||
        !Number.isFinite(m.validFrom.getTime()) || !Number.isFinite(m.validUntil.getTime()) ||
        m.validFrom >= m.validUntil ||
        m.companyModules.length !== 1) throw new Error('Module is not eligible for renewal');
    const local = m.companyModules[0];
    if ((local.companyId !== null && local.companyId !== '__default__') ||
        !local.isActive || !local.licensedAt) throw new Error('Module is not eligible for renewal');
    return {moduleId: m.id, code:m.code, validFrom:m.validFrom.toISOString(), validUntil:m.validUntil.toISOString()};
  });
}
