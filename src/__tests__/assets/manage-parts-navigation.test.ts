import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const detail = fs.readFileSync('src/components/modules/AssetDetailPage.tsx', 'utf8');

describe('component Manage Parts navigation', () => {
  it('moves from Components to the BOM store-linkage panel', () => {
    expect(detail).toContain("loadComponentSpareParts(c.id);");
    expect(detail).toContain("setActiveTab('bom');");
    expect(detail).toContain("document.getElementById('component-store-linkage')");
  });

  it('keeps row actions in one accessible dropdown and respects module gates', () => {
    const table = detail.slice(detail.indexOf('data-testid="asset-components-table"'), detail.indexOf('{selectedComponentId && (', detail.indexOf('data-testid="asset-components-table"')));
    expect(table.match(/<DropdownMenuTrigger/g)).toHaveLength(1);
    expect(table).toContain('aria-label={`Actions for ${c.componentCode}`}');
    expect(table).toContain('!repairsPilot && twinEnabled');
    expect(table).toContain('canEditComponentParameters && <DropdownMenuItem');
    expect(table).toContain('bomEnabled && <DropdownMenuItem');
    expect(table).toContain('printComponentLabel(c)');
    expect(table).not.toContain('min-w-[860px]');
  });

  it('gives the target linkage card a stable scroll anchor', () => {
    expect(detail).toContain('id="component-store-linkage"');
    expect(detail).toContain('Component Spare Parts & Store Linkage');
  });
});
