import {readFileSync,existsSync} from 'node:fs';
import {describe,it,expect} from 'vitest';
import {PAGE_GUIDES} from '@/lib/page-guides';
import {PM_GUIDE_PAGES} from '@/lib/pm-guide-pages';
const source=readFileSync('src/components/EAMApp.tsx','utf8');
const loaders=source.split('const pageLoaders:')[1].split('\n};')[0];
const registered=[...loaders.matchAll(/^  '([^']+)':/gm)].map(x=>x[1]);
describe('contextual page guide catalog',()=>{
 it('covers every registered page, including detail routes and legacy aliases',()=>{
  expect(registered.length).toBeGreaterThan(100);
  expect(registered.filter(id=>!PAGE_GUIDES[id])).toEqual([]);
  expect(Object.keys(PAGE_GUIDES).filter(id=>!registered.includes(id))).toEqual([]);
 });
 it('provides nonempty page-specific guidance, visual values, result and caution',()=>{
  for(const [id,g] of Object.entries(PAGE_GUIDES)){
   expect(g.title,id).toBeTruthy();expect(g.purpose,id).toBeTruthy();expect(g.steps.length,id).toBeGreaterThanOrEqual(3);
   expect(g.steps.every(x=>x.trim().length>0),id).toBe(true);
   expect(g.fields.length,id).toBeGreaterThanOrEqual(2);
   expect(g.fields.every(f=>f.label.trim()&&f.value.trim()),id).toBe(true);
   expect(g.example,id).toBeTruthy();expect(g.result,id).toBeTruthy();expect(g.caution,id).toContain('fictional');
   expect(g.related.filter(x=>!registered.includes(x)),id).toEqual([]);
  }
 });
 it('preserves the verified PM steps and respects module and repair ownership',()=>{
  for(const [id,pm] of Object.entries(PM_GUIDE_PAGES))expect(PAGE_GUIDES[id].steps).toEqual(pm.steps);
  expect(PAGE_GUIDES['maintenance-requests'].caution).toContain('no assembly or subassembly');
  expect(PAGE_GUIDES['settings-modules'].caution).toContain('Only the vendor Super Admin');
  expect(PAGE_GUIDES['settings-hierarchy'].steps.join(' ')).toContain('Edit Hierarchy');
 });
 it('renders a visibility-gated guide with fictional examples and scoped related navigation',()=>{
  const view=readFileSync('src/components/shared/PageGuide.tsx','utf8');
  expect(source).toContain('currentPageVisible && <PageGuide key={currentPage}');
  expect(view).toContain('pageHasPermission(id,hasPermission,isAdmin())');
  expect(view).toContain('pageModuleIsEnabled(id,modules)');
  expect(view).toContain('not an exact screenshot');
  expect(view).not.toContain('api.post');expect(view).not.toContain('api.patch');
 });
});

describe('reviewed form screenshot library',()=>{
 it('includes all four reviewed PNG assets and limits the full asset form to active Assets installations',()=>{
  for(const file of ['actual-create-hierarchy-desktop','actual-create-hierarchy-mobile','actual-new-request-desktop','actual-new-request-mobile']){
   const path='public/help/screenshots/'+file+'.png';
   expect(existsSync(path)).toBe(true);
   expect(readFileSync(path).subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  }
  const view=readFileSync('src/components/shared/PageGuide.tsx','utf8');
  expect(view).toContain("fullAssets&&['maintenance-requests','create-mr']");
  expect(view).toContain("modules?.has('assets')===true");
  expect(view).toContain('isolated training installation');
 });
});

describe('standalone Repairs screenshot library',()=>{
 it('includes six verified role-specific standalone training images',()=>{
  for(const mode of ['machine-register','manual-request','registered-request'])for(const size of ['desktop','mobile']){
   const path='public/help/screenshots/actual-standalone-'+mode+'-'+size+'.png';
   expect(existsSync(path)).toBe(true);
   expect(readFileSync(path).subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  }
  const view=readFileSync('src/components/shared/PageGuide.tsx','utf8');
  expect(view).toContain("modules?.has('repairs')===true&&!modules.has('assets')");
  expect(view).toContain("x.id!=='machine-register'||admin");
  expect(view).toContain('Saving the machine is separate from submitting the repair request.');
 });
});

describe('page guide independent navigation layout',()=>{
 it('opts into a non-scrolling dialog body and two bounded independent scroll regions',()=>{
  const view=readFileSync('src/components/shared/PageGuide.tsx','utf8');
  expect(view).toContain('bodyClassName="flex flex-col overflow-hidden"');
  for(const id of ['page-guide-navigation-scroll','page-guide-walkthrough-scroll']){
   const region=view.split('data-testid="'+id+'"')[1].split('>')[0];
   expect(region).toContain('overflow-y-auto');
   expect(region).toContain('overscroll-contain');
   expect(region).toContain('min-h-0');
  }
  expect(view).toContain('walkthroughPane.current.scrollTop=0');
  expect(view).toContain('nav.scrollTop+=item.bottom-viewport.bottom');
  const dialog=readFileSync('src/components/shared/ResponsiveDialog.tsx','utf8');
  expect(dialog).toContain('bodyClassName?: string');
  expect(dialog.match(/bodyClassName\)\}/g)).toHaveLength(2);
 });
});
