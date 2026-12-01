import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const explorer = readFileSync('src/components/digital-twin/MachineVisualExplorer.tsx', 'utf8');
const workspace = readFileSync('src/components/digital-twin/machine-visual-workspace.module.css','utf8');
const assetDetail = readFileSync('src/components/modules/AssetDetailPage.tsx', 'utf8');
const inspection = readFileSync('src/components/modules/pm/PmInspectionWorksheetPanel.tsx', 'utf8');
const portfolio = readFileSync('src/components/modules/pm/PmPortfolioCompliancePanel.tsx', 'utf8');

describe('mobile asset explorer and preventive maintenance layout', () => {
  it('eliminates 560px empty hierarchy padding and keeps desktop independently scrollable', () => {
    expect(explorer).not.toContain('h-[560px]');
    expect(workspace).toContain('max-height:min(72dvh,760px)');
    expect(explorer).toContain('overflow-y-auto overscroll-contain');
    expect(explorer).not.toContain('<ScrollArea');
    expect(workspace).toContain('max-height:none; min-height:0');
    expect(explorer).toContain('min-h-0 flex-1 overflow-y-auto overscroll-contain');
  });

  it('fits the dark schematic within mobile viewport without cutting off a 900px bitmap', () => {
    expect(explorer).toContain('viewBox={`0 0 ${width} ${height}`}');
    expect(explorer).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(explorer).toContain('className="block h-full w-full min-w-0 max-w-full');
    expect(workspace).toContain('min-height:380px');
    expect(explorer).toContain('styles.canvas+" relative w-full min-w-0 max-w-full overflow-hidden');
    expect(explorer).toContain('min-w-0 max-w-full px-1.5 pt-0 sm:px-6');
    expect(explorer).toContain('relative mt-2 w-full min-w-0 max-w-full overflow-hidden rounded-xl');
  });

  it('lays out the seven modes in two rows of three and four at every pane width', () => {
    expect(explorer).toContain('aria-label="Visual explorer modes"');
    expect(explorer).toContain('grid-cols-12 items-stretch');
    expect(explorer.match(/<TabsTrigger value="(?:model3d|photo|site-scan)" className="col-span-4/g)).toHaveLength(3);
    expect(explorer.match(/<TabsTrigger value="(?:realistic|diagram|technical2d|exploded)" className="col-span-3/g)).toHaveLength(4);
    expect(explorer).not.toContain('xl:grid-cols-7');
    expect(explorer).not.toContain('sm:absolute sm:left-3 sm:top-3');
  });

  it('keeps both asset hierarchy actions in one mobile row', () => {
    expect(assetDetail).toContain('grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:justify-end');
    expect(assetDetail).toContain('value="visual-explorer" className="-mx-2 mt-4 min-w-0 space-y-4 sm:mx-0"');
    expect(assetDetail).toContain('<span className="sm:hidden">Commission</span>');
    expect(assetDetail).toContain('<span className="sm:hidden">Add Item</span>');
    expect(assetDetail).toContain('Commission Hierarchy');
    expect(assetDetail).toContain('Add Hierarchy Item');
  });

  it('renders scheduled PM tasks as compact mobile rows with an accessible View details action', () => {
    expect(inspection).toContain('data-testid="pm-scheduled-compact-row"');
    expect(inspection).toContain('onClick={() => setScheduledDetail(task)}>View</Button>');
    expect(inspection).toContain('open={Boolean(scheduledDetail)}');
    expect(inspection).toContain('aria-label="Scheduled inspection assignments"');
    expect(inspection).toContain('Configure Check');
    expect(inspection).toContain('setPlanComponentId(scheduledDetail.component!.id)');
  });

  it('makes all three PM risk reports mobile-readable while retaining scrollable desktop detail tables', () => {
    expect(portfolio).toContain('data-testid="pm-department-risk-mobile"');
    expect(portfolio).toContain('data-testid="pm-machine-risk-mobile"');
    expect(portfolio).toContain('data-testid="pm-oldest-overdue-mobile"');
    expect(portfolio.match(/className="hidden max-w-full overflow-x-auto overscroll-x-contain sm:block"/g)).toHaveLength(3);
    expect(portfolio).toContain('className="min-w-[600px]"');
    expect(portfolio).toContain('className="min-w-[700px]"');
    expect(portfolio).toContain('className="min-w-[750px]"');
  });
});
