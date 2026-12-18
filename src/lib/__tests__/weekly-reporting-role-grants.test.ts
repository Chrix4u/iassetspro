import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const seeds = ['prisma/seed.ts', 'prisma/seed-all.ts', 'prisma/seed-missing.ts', 'prisma/seed-permissions-only.ts'];
const entry = ['view', 'create', 'update', 'export'];
const review = ['view', 'approve', 'reconcile', 'export'];
function weeklyActions(src: string, role: string) {
  const body = src.split('  ' + role + ': [\n')[1]?.split('\n  ],')[0] ?? '';
  return [...body.matchAll(/'production_records\.([a-z]+)'/g)].map(m => m[1]).sort();
}
describe('weekly reporting role separation', () => {
  for (const seed of seeds) {
    it(seed + ' defines permitted entry and review roles', () => {
      const src = readFileSync(seed, 'utf8');
      expect(src).toContain("production_records: ['view', 'create', 'update', 'approve', 'export', 'reconcile']");
      expect(weeklyActions(src, 'production_manager')).toEqual([...entry].sort());
      expect(weeklyActions(src, 'production_planner')).toEqual([...entry].sort());
      expect(weeklyActions(src, 'plant_manager')).toEqual([...review].sort());
      expect(weeklyActions(src, 'production_operator')).toEqual([]);
    });
  }
  it('UAT manager receives weekly entry permissions, without review', () => {
    const src = readFileSync('scripts/seed-repairs-uat-rbac.ts', 'utf8');
    expect(weeklyActions(src, 'production_manager')).toEqual([...entry].sort());
  });
  it('existing-installation migration is additive and separates entry and approval', () => {
    const src = readFileSync('prisma/migrations/20261218130000_weekly_reporting_role_grants/migration.sql', 'utf8');
    expect(src).not.toMatch(/\b(?:DELETE|TRUNCATE|DROP|UPDATE)\s+(?:"|TABLE)/i);
    expect(src).toContain("ARRAY['production_manager','production_planner']");
    expect(src).toContain("ARRAY['view','create','update','export']");
    expect(src).toContain("SELECT 'plant_manager'");
    expect(src).toContain("ARRAY['view','approve','reconcile','export']");
    expect(src).toContain('ON CONFLICT ("roleId", "permissionId") DO NOTHING');
  });
});
