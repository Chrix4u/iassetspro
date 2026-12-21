import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WeeklyOperatingRecordsPage, type Row } from '../WeeklyOperatingRecordsPage';

vi.unmock('lucide-react');
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), canUpdate: true }));
vi.mock('@/lib/api', () => ({api: {get: mocks.get, post: mocks.post, put: mocks.put}}));
vi.mock('@/stores/authStore', () => ({useAuthStore: (select: (s: {hasPermission: (p: string) => boolean}) => unknown) => select({hasPermission: () => mocks.canUpdate})}));
vi.mock('sonner', () => ({toast: {error: vi.fn(), success: vi.fn()}}));

const row = (inputs: Row['inputs'], locked = false, recordStatus = 'draft'): Row => ({
  assetId: 'fixture-machine', code: 'FIX', name: 'Fixture', plant: 'Test', department: null, productionLineId: null,
  inputs, remarks: null, recordId: null, recordStatus, locked,
  engineering: {downtimeMinutes: 0, failures: 0, provisional: false, events: []},
  metrics: {ot: {na:true}, mtbf: {na:true}, mttr: {na:true}, availabilityPct: {na:true}, failureRatePer100OpMinutes: {na:true}, utilizationPct: {na:true}, varianceMinutes: null, statusFlags: {recordIncomplete:true, engineeringOpen:false}},
  reconciliation: {status:'pending', varianceMinutes:null},
});
let root: Root, host: HTMLDivElement;
const valid = {at:1440, st:480, dt:180};
const getSubmit = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Submit Weekly Records'))!;
async function mount(rows: Row[]) {
  mocks.get.mockImplementation(async (url: string) => url.includes('/api/production-records/weekly?') ? ({success:true,data:{rows, completion:{expected:rows.length,submitted:0,approved:0,incomplete:0,outstanding:rows.length},page:{offset:0,limit:200,total:rows.length,filtered:rows.length},weekStartDate:'2026-12-14',weekEndDate:'2026-12-20'}}) : ({success:true,data:[]}));
  await act(async () => {root.render(<WeeklyOperatingRecordsPage />);});
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class {observe() {} disconnect() {}});
  mocks.canUpdate = true; mocks.get.mockReset(); mocks.post.mockReset(); mocks.put.mockReset();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();});

describe('Weekly record submission controls', () => {
  it('contains both actions within a full-width mobile group and keeps the compact desktop layout', async () => {
    await mount([]);
    const actions = host.querySelector('[role="group"][aria-label="Weekly record actions"]');
    expect(actions).not.toBeNull();
    expect(actions!.classList).toContain('w-full');
    expect(actions!.classList).toContain('grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]');
    expect(actions!.classList).toContain('md:flex-wrap');
    expect(actions!.querySelector('[aria-live="polite"]')?.classList).toContain('col-span-2');
    const buttons = Array.from(actions!.querySelectorAll('button'));
    expect(buttons.map(button => button.textContent?.trim())).toEqual(['Save Draft', 'Submit Weekly Records']);
    for (const button of buttons) {
      expect(button.classList).toContain('min-h-11');
      expect(button.classList).toContain('whitespace-normal');
      expect(button.classList).toContain('md:h-7');
    }
    expect(getSubmit().disabled).toBe(true);
  });
  it('disables bulk submission on an empty register', async () => {await mount([]); expect(getSubmit().disabled).toBe(true); getSubmit().click(); expect(mocks.post).not.toHaveBeenCalled();});
  it('disables submission for missing, invalid and locked input', async () => {await mount([row({at:1440,st:480,dt:null}), {...row({...valid,dt:500}),assetId:'fixture-invalid'}, {...row(valid,true),assetId:'fixture-locked'}]); expect(getSubmit().disabled).toBe(true);});
  it('enables only valid editable input and submits only that row', async () => {await mount([row(valid), {...row({at:null,st:null,dt:null}),assetId:'blank'}]); expect(getSubmit().disabled).toBe(false); mocks.post.mockResolvedValue({success:true}); await act(async()=>getSubmit().click()); expect(mocks.post).toHaveBeenCalledTimes(1); expect(mocks.post).toHaveBeenCalledWith('/api/production-records/weekly', expect.objectContaining({assetId:'fixture-machine',action:'submit',record:expect.objectContaining(valid)}));});
  it('requires update permission and leaves week and year controls wide enough', async () => {mocks.canUpdate=false; await mount([row(valid)]); expect(getSubmit().disabled).toBe(true); expect(host.querySelector('[aria-label="Reporting year"]')?.className).toContain('w-[92px]'); expect(host.querySelector('[aria-label="Reporting week"]')?.className).toContain('w-[72px]');});
});
