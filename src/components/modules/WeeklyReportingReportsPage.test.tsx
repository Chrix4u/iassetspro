import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WeeklyReportingReportsPage } from './WeeklyReportingReportsPage';

const calls = vi.hoisted(() => ({ get: vi.fn(), getRaw: vi.fn() }));
vi.mock('@/lib/api', () => ({ api: calls, getAuthHeaders: () => ({ 'x-plant-id': 'gtp' }) }));
vi.unmock('lucide-react');
vi.mock('recharts', () => ({
  ResponsiveContainer: () => null, BarChart: () => null, Bar: () => null, XAxis: () => null, YAxis: () => null, Tooltip: () => null,
}));
const data = {
  period: { label: '2025-03', kind: 'month', since: '2025-03-01T00:00:00.000Z', until: '2025-04-01T00:00:00.000Z' },
  fleet: { otTotal: 960 }, groups: [], downtimeRanking: [], unresolvedDiscrepancies: 0,
  completion: { expected: 1, submitted: 1, approved: 1, incomplete: 0, outstanding: 0 },
  filterOptions: { machines: [
    { id: 'machine-a', assetTag: 'MCA-007', name: 'Press Seven', plantId: 'gtp', plantName: 'Tema', departmentId: 'd1', departmentName: 'Printing', area: 'Line 7' },
    { id: 'machine-b', assetTag: 'MCA-010', name: 'Press Ten', plantId: 'gtp', plantName: 'Tema', departmentId: 'd1', departmentName: 'Printing', area: 'Line 10' },
  ] },
};
const endpoint = (call: unknown[]) => new URL(String(call[0]), 'https://test.invalid');

let host: HTMLDivElement, root: Root;
const button = (name: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === name)!;
const field = (name: string) => Array.from(host.querySelectorAll('label')).find(l => l.firstChild?.textContent === name)?.querySelector('select, input') as HTMLInputElement | HTMLSelectElement;
async function change(name: string, value: string) {
  const element = field(name);
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
const mount = () => act(async () => root.render(<WeeklyReportingReportsPage />));
const click = (name: string) => act(async () => button(name).click());

describe('Machine Performance Reports', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    calls.get.mockReset().mockResolvedValue({ success: true, data });
    calls.getRaw.mockReset().mockResolvedValue(new Response('%PDF-test', {
      headers: { 'Content-Type': 'application/pdf' },
    }));
  });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it('fetches the chosen historical month and machine, then exports the same report query', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:report-fixture') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    await mount();
    expect(button('Excel').disabled).toBe(false);
    await change('Reporting period', 'month');
    await change('Year', '2025');
    await change('Month', '3');
    await change('Site', 'gtp');
    await change('Department', 'd1');
    await change('Area / line', 'Line 7');
    await change('Search machine name or code', '007');
    const machine = Array.from(host.querySelectorAll('label')).find(l => l.textContent?.includes('MCA-007'));
    await act(async () => machine!.querySelector('input')!.click());
    expect(button('Excel').disabled).toBe(true);
    await click('Apply filters');
    expect(calls.get).toHaveBeenCalledTimes(2);
    const query = endpoint(calls.get.mock.calls[1]).searchParams;
    expect(Object.fromEntries(query)).toMatchObject({ period: 'month', at: '2025-03-01', assetId: 'machine-a', area: 'Line 7', plantId: 'gtp', departmentId: 'd1' });
    expect(button('Print / PDF').disabled).toBe(false);
    await click('Print / PDF');
    expect(host.querySelector('a[href="blob:report-fixture"]')?.textContent).toBe('Open printable PDF');
    const out = endpoint(calls.getRaw.mock.calls[0]);
    expect(out.pathname).toBe('/api/production-records/analytics/export');
    expect(out.searchParams.get('format')).toBe('pdf');
    out.searchParams.delete('format');
    query.delete('includeFilterOptions');
    expect(out.searchParams.toString()).toBe(query.toString());
  });

  it('puts machine search and both filter actions in the responsive desktop row', async () => {
    await mount();
    const row = host.querySelector('[aria-label="Machine filter and report actions"]');
    expect(row?.classList).toContain('lg:flex-row');
    expect(row?.querySelector('input[type="search"]')).not.toBeNull();
    expect(row?.contains(button('Apply filters'))).toBe(true);
    expect(row?.contains(button('Reset filters'))).toBe(true);
  });

  it('distinguishes an empty register from a search with no matches', async () => {
    calls.get.mockResolvedValueOnce({ success: true, data: { ...data, filterOptions: { machines: [] } } });
    await mount();
    await change('Search machine name or code', 'missing');
    expect(host.textContent).toContain('No active top-level machines are registered in the current site scope.');
    expect(host.textContent).not.toContain('No matching machines.');
  });

  it('retries the same failed request instead of leaving users stuck', async () => {
    calls.get.mockResolvedValueOnce({ success: false, error: 'Fixture unavailable' });
    await mount();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Fixture unavailable');
    await click('Retry');
    expect(calls.get).toHaveBeenCalledTimes(2);
    expect(calls.get.mock.calls[0][0]).toBe(calls.get.mock.calls[1][0]);
    expect(button('Excel').disabled).toBe(false);
  });
});
