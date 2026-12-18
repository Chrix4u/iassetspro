import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

/**
 * Defects 1-3 regression: the complete migration chain must apply and
 * preserve data on a REAL disposable PostgreSQL (pgserver). Runs the
 * Node integration harness (19 assertions: clean install, upgrade with
 * history incl. the NOT NULL+DEFAULT 0 hazard, overlapping-outage union,
 * ISO year-boundary attribution, idempotency).
 *
 * Skips (with a clear message, counted as skipped — not silently passed)
 * when no real PostgreSQL can be provisioned in this environment.
 */
describe('migration chain — real disposable PostgreSQL (defects 1-3)', () => {
  it.runIf(existsSync('/home/z/.venv/lib/python3.12/site-packages/pgserver/__init__.py'))(
    'clean install + upgrade with history + idempotency (19 checks)',
    () => {
      const out = execFileSync(
        'node',
        ['scripts/migration-integration-test.js'],
        { cwd: process.cwd(), timeout: 280000, encoding: 'utf-8' },
      );
      expect(out).toContain('REAL POSTGRESQL MIGRATION VALIDATION: ALL CHECKS PASSED');
      expect(out).not.toContain('FAILED:');
    },
    300000,
  );
});
