import React, {act} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const {client}=vi.hoisted(()=>{
 const client='a'.repeat(40);
 vi.stubEnv('NEXT_PUBLIC_BUILD_VERSION',client);
 return {client};
});
vi.mock('@/hooks/useOfflineSync',()=>({useOfflineSync:vi.fn()}));
vi.mock('@/stores/authStore',()=>({useAuthStore:(select:(s:{isAuthenticated:boolean})=>unknown)=>select({isAuthenticated:false})}));
vi.mock('@/lib/offline-queue-storage',()=>({OfflineQueueStorage:{getBackend:vi.fn().mockResolvedValue('indexeddb')}}));
vi.mock('@/lib/api',()=>({OFFLINE_CACHE_STATE_EVENT:'iassetspro:offline-cache-state'}));

import {OfflineStorageBootstrap} from '../OfflineStorageBootstrap';
const newer='b'.repeat(40);
const reply=(buildVersion:unknown)=>({ok:true,json:async()=>({buildVersion})}) as Response;
describe('confirmed deployed version banner',()=>{
 let root:Root,host:HTMLDivElement,worker:EventTarget,fetchMock:ReturnType<typeof vi.fn>;
 let deployed:unknown;
 let originalWorker:PropertyDescriptor|undefined;
 let originalAct:PropertyDescriptor|undefined;
 const banner=()=>host.querySelector('[data-testid="app-update-banner"]');
 const fire=async(target:EventTarget,type:string)=>{await act(async()=>{target.dispatchEvent(new Event(type));});};
 beforeEach(()=>{
  deployed=client;
  fetchMock=vi.fn(async()=>reply(deployed));
  vi.stubGlobal('fetch',fetchMock);
  originalAct=Object.getOwnPropertyDescriptor(globalThis,'IS_REACT_ACT_ENVIRONMENT');
  Object.defineProperty(globalThis,'IS_REACT_ACT_ENVIRONMENT',{configurable:true,writable:true,value:true});
  originalWorker=Object.getOwnPropertyDescriptor(navigator,'serviceWorker');
  worker=Object.assign(new EventTarget(),{controller:{},register:vi.fn().mockResolvedValue({scope:'/',update:vi.fn().mockResolvedValue(undefined)}),getRegistration:vi.fn().mockResolvedValue(undefined)});
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:worker});
  host=document.createElement('div');document.body.appendChild(host);root=createRoot(host);
 });
 afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();
  if(originalWorker)Object.defineProperty(navigator,'serviceWorker',originalWorker);else Reflect.deleteProperty(navigator,'serviceWorker');
  if(originalAct)Object.defineProperty(globalThis,'IS_REACT_ACT_ENVIRONMENT',originalAct);else Reflect.deleteProperty(globalThis,'IS_REACT_ACT_ENVIRONMENT');
  vi.unstubAllGlobals();
 });
 const mount=async()=>{await act(async()=>root.render(<OfflineStorageBootstrap/>));};

 it('never announces an update when controller changes after a same-version refresh',async()=>{
  await mount();
  expect(fetchMock).toHaveBeenCalledWith('/api/health',expect.objectContaining({cache:'no-store'}));
  expect(banner()).toBeNull();
  await fire(worker,'controllerchange');
  await fire(worker,'controllerchange');
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(banner()).toBeNull();
 });
 it('shows a confirmed mismatch and clears it when the server matches again',async()=>{
  await mount();deployed=newer;
  await fire(worker,'controllerchange');
  expect(banner()?.textContent).toContain('aaaaaaaa → bbbbbbbb');
  deployed=client;
  await fire(window,'online');
  expect(banner()).toBeNull();
  await fire(worker,'controllerchange');
  expect(banner()).toBeNull();
 });
 it('ignores unknown versions and does not invent an update on a failed check',async()=>{
  deployed='unknown';await mount();expect(banner()).toBeNull();
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  await fire(worker,'controllerchange');expect(banner()).toBeNull();
 });
 it('does not let an older health response resurrect a cleared warning',async()=>{
  await mount();
  let resolveOld!:(r:Response)=>void;
  fetchMock.mockImplementationOnce(()=>new Promise<Response>(resolve=>{resolveOld=resolve;}));
  await fire(worker,'controllerchange');
  await fire(window,'online');expect(banner()).toBeNull();
  await act(async()=>resolveOld(reply(newer)));
  expect(banner()).toBeNull();
 });
});
