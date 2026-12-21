import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const dashboard = readFileSync('src/components/modules/DashboardPages.tsx', 'utf8');
describe('GTP operational KPI row', () => {
  it('renders maintenance cost and asset risk within one responsive grid', () => {
    const cost = dashboard.indexOf('label="Maintenance Cost"');
    const risk = dashboard.indexOf('label="Assets at Risk"');
    const grid = dashboard.indexOf('return cards.length > 0 ?', risk);
    expect(cost).toBeGreaterThan(0);
    expect(risk).toBeGreaterThan(cost);
    expect(grid).toBeGreaterThan(risk);
    expect(dashboard.slice(cost, grid)).not.toContain('{cards}');
    expect(dashboard.slice(grid, grid + 450)).toContain('repeat(auto-fit,minmax(min(100%,240px),1fr))');
    expect(dashboard.slice(grid, grid + 450)).toContain('{cards}');
  });
});
