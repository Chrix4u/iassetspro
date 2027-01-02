import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {renewalNotificationEnhancement} from '../vendor-console-views';
beforeEach(()=>{vi.useFakeTimers();Object.defineProperty(document,'hidden',{configurable:true,value:false});document.body.innerHTML='<a href="/renewals"><span data-renewal-count hidden></span></a><span data-renewal-count></span>';});
afterEach(()=>{vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();document.body.innerHTML='';});
it('displays pending count on both navigation indicators and refreshes without a page reload',async()=>{
 const fetcher=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({pending:1,complete:true}),{headers:{'content-type':'application/json'}})).mockResolvedValueOnce(new Response(JSON.stringify({pending:2,complete:true}),{headers:{'content-type':'application/json'}}));
 vi.stubGlobal('fetch',fetcher);
 new Function(renewalNotificationEnhancement)();
 await vi.advanceTimersByTimeAsync(0);
 expect([...document.querySelectorAll('[data-renewal-count]')].map(e=>e.textContent)).toEqual(['1','1']);
 expect(document.querySelector('[data-renewal-count]')?.hasAttribute('hidden')).toBe(false);
 await vi.advanceTimersByTimeAsync(30000);
 expect([...document.querySelectorAll('[data-renewal-count]')].map(e=>e.textContent)).toEqual(['2','2']);
 expect(fetcher).toHaveBeenCalledWith('/notifications/renewals',expect.objectContaining({credentials:'same-origin',cache:'no-store'}));
});
