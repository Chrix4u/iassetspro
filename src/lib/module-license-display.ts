type LicenseDatum = { isCore: boolean; validFrom?: string | null; validUntil?: string | null };
type LicenseDisplay = {
  state: 'core' | 'no-expiry' | 'current' | 'soon' | 'expired' | 'scheduled' | 'unknown';
  expiry: string;
  detail?: string;
};

const dayMs = 86_400_000;
const utc = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const timestamp = (value: string) => new Date(value).getTime();
const format = (ms: number) => utc.format(new Date(ms)) + ' UTC';

export function getModuleLicenseDisplay(module: LicenseDatum, now = Date.now()): LicenseDisplay {
  if (module.isCore) return { state: 'core', expiry: 'Not applicable', detail: 'Core platform module' };
  const until = module.validUntil == null ? null : timestamp(module.validUntil);
  const from = module.validFrom == null ? null : timestamp(module.validFrom);
  if ((until !== null && !Number.isFinite(until)) || (from !== null && !Number.isFinite(from))) {
    return { state: 'unknown', expiry: 'Unavailable', detail: 'Contact Lightworld Technologies to verify.' };
  }
  const expiry = until === null ? 'No expiry date set' : format(until);
  // The server treats the expiry instant itself as valid (validUntil >= now).
  if (until !== null && until < now) return { state: 'expired', expiry, detail: 'License expired' };
  if (from !== null && from > now) return { state: 'scheduled', expiry, detail: 'Valid from ' + format(from) };
  if (until === null) return { state: 'no-expiry', expiry };
  const days = Math.ceil((until - now) / dayMs);
  if (days <= 30) return { state: 'soon', expiry, detail: days === 0 ? 'Expires now' : 'Expiring soon · ' + days + (days === 1 ? ' day remaining' : ' days remaining') };
  return { state: 'current', expiry, detail: days + ' days remaining' };
}

/** Semantic, theme-aware colors; never infer license validity from activation. */
export function getModuleLicenseTone(state: LicenseDisplay['state']): string {
  switch (state) {
    case 'current': return 'text-emerald-700 dark:text-emerald-400';
    case 'expired': return 'text-red-600 dark:text-red-400';
    case 'soon':
    case 'scheduled': return 'text-amber-700 dark:text-amber-400';
    default: return 'text-foreground';
  }
}
