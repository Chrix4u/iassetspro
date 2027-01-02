import React, { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ api: { get } }));
vi.mock('lucide-react', () => ({
  AlertTriangle: () => <svg/>, CalendarClock: () => <svg/>, Download: () => <svg/>,
  Loader2: () => <svg/>, RefreshCw: () => <svg/>,
}));
vi.mock('@/components/ui/select', () => {
  const SelectContent = ({ children }: { children: ReactNode }) => <>{children}</>;
  return {
    Select({ value, onValueChange, children }: { value: string; onValueChange: (value: string)=>void; children: ReactNode }) {
      return <select value={value} onChange={e=>onValueChange(e.target.value)}>
        {React.Children.toArray(children).filter(child=>React.isValidElement(child)&&child.type===SelectContent)}
      </select>;
    },
    SelectContent,
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectItem: ({ value,children }: { value:string;children:ReactNode }) => <option value={value}>{children}</option>,
  };
});
import { PmSchedulingConflictsPanel } from '@/components/modules/pm/PmSchedulingConflictsPanel';

const report = (woNumber:string,windowDays:number,overflow=false) => ({
  success:true,data:{
    conflicts:overflow?[{code:'parallel_machine_work',severity:'review',firstId:'1',secondId:'2',firstWo:'WO-1',secondWo:'WO-2',plantId:'plant-1',assetName:'Pump',overlapStart:'2027-01-02T00:00:00Z',overlapEnd:'2027-01-02T01:00:00Z',explanation:'Review overlap'}]:[],windowIssues:[{id:woNumber,woNumber,code:'missing_start',message:'Planned start is missing or invalid'}],
    evaluated:1,overflow,checkedAt:'2027-01-02T00:00:00Z',
    from:'2027-01-02T00:00:00Z',to:'2027-02-01T00:00:00Z',windowDays,
  },
});
function deferred<T>() {
  let resolve!: (value:T)=>void;
  const promise=new Promise<T>(r=>{resolve=r;});
  return {promise,resolve};
}
describe('PM conflict panel report scope and export controls',()=>{
  afterEach(()=>vi.clearAllMocks());
  it('never restores an older report after a filter change; enables CSV for window issues alone',async()=>{
    Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
    const previous=deferred<ReturnType<typeof report>>();
    const latest=deferred<ReturnType<typeof report>>();
    get.mockImplementation((url:string)=>url==='/api/plants'
      ?Promise.resolve({success:true,data:[]})
      :url.includes('windowDays=30')?previous.promise:latest.promise);
    const host=document.createElement('div');
    document.body.append(host);const root=createRoot(host);
    try {
      await act(async()=>root.render(<PmSchedulingConflictsPanel/>));
      const csv=()=>[...host.querySelectorAll('button')].find(b=>b.textContent?.trim()==='CSV')!;
      expect(csv().disabled).toBe(true);
      const selector=host.querySelector('select')!;
      await act(async()=>{
        selector.value='7';
        selector.dispatchEvent(new Event('change',{bubbles:true}));
      });
      expect(csv().disabled).toBe(true);
      await act(async()=>latest.resolve(report('WO-LATEST',7)));
      expect(host.textContent).toContain('WO-LATEST');
      await act(async()=>previous.resolve(report('WO-STALE',30)));
      expect(host.textContent).not.toContain('WO-STALE');
      expect(host.textContent).toContain('WO-LATEST');
      expect(csv().disabled).toBe(false);
    } finally {
      await act(async()=>root.unmount());host.remove();
    }
  });
  it('does not export a truncated conflict report',async()=>{
    Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
    get.mockImplementation((url:string)=>Promise.resolve(url==='/api/plants'
      ? {success:true,data:[]} : report('WO-INCOMPLETE',30,true)));
    const host=document.createElement('div');
    document.body.append(host);const root=createRoot(host);
    try {
      await act(async()=>root.render(<PmSchedulingConflictsPanel/>));
      expect(host.textContent).toContain('displayed result is incomplete');
      const csv=[...host.querySelectorAll('button')].find(b=>b.textContent?.trim()==='CSV')!;
      expect(csv.disabled).toBe(true);
    } finally {
      await act(async()=>root.unmount());host.remove();
    }
  });
});
