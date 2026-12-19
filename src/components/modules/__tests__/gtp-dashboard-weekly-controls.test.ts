import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const dashboard = readFileSync('src/components/modules/DashboardPages.tsx', 'utf8');
const weekly = readFileSync('src/components/modules/WeeklyOperatingRecordsPage.tsx', 'utf8');

describe('GTP dashboard and weekly-entry UX contract', () => {
  it('places the cost and risk cards in a single responsive grid', () => {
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
  it('gates both row and weekly submission on valid eligible records', () => {
    expect(weekly).toContain('rows.filter(r => canSubmitWeeklyRow(r, draftOf(r)))');
    expect(weekly).toContain('disabled={submissionBlocked || readyRows.length === 0}');
    expect(weekly).toContain('submissionBlocked || submittingRef.current || flushingRef.current || targets.length === 0');
    expect(weekly).toContain('disabled={submissionBlocked || !canSubmitWeeklyRow(r, draftOf(r))}');
  });
  it('preserves enough width for reporting year and week fields', () => {
    expect(weekly).toMatch(/w-\[86px\] shrink-0[^"]*" aria-label="Reporting year"/);
    expect(weekly).toMatch(/w-\[68px\] shrink-0[^"]*" aria-label="Reporting week"/);
  });
});
