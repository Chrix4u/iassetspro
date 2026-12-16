// @vitest-environment node
import {describe,it,expect} from 'vitest';
import {detailPage,draftPage,listPage,requestsPage,ownerMenu} from '../vendor-console-views';
import type {VendorCustomer} from '../vendor-customer-registry';
import type {VendorConsoleOperator} from '../vendor-console-operators';
const customer:VendorCustomer={id:'gtp',companyId:'c1',database:'private_db',hostname:'gtp.example.test',environment:'production',profile:'full'};
const owner:VendorConsoleOperator={id:'lightworld',tokenHash:'a'.repeat(64),customers:['gtp'],requesterActors:{gtp:'actor'}};
const base={core:false,allowed:true,vendorAuthorized:false,licensed:false,operational:false,requiresReview:false,validFrom:null,validUntil:null};
const snapshot={customer,companyName:'GTP <test>',observedAt:'2026-12-08T00:00:00Z',modules:[{...base,code:'repairs',operational:true,vendorAuthorized:true,licensed:true},{...base,code:'preventive_maintenance'},{...base,code:'core',core:true},{...base,code:'foreign',allowed:false},{...base,code:'ambiguous',requiresReview:true}]};
describe('vendor workspace presentation',()=>{
 it('uses the same workspace destinations in desktop and collapsible mobile sidebars',()=>{
  const html=listPage([customer]);
  expect(html).toContain('<aside class="sidebar">');
  expect(html).toContain('<details class="mobile-menu">');
  expect(html).toContain('<aside class="mobile-sidebar"');
  expect(html).toContain('aria-label="Toggle main navigation"');
  expect(html).not.toContain('class="tabs mobile-nav"');
  for(const href of ['/overview','/licensing','/contracts','/commercial','/profile','/security']){
   expect(html.split('href="'+href+'"').length).toBeGreaterThanOrEqual(3);
  }
  const menu=ownerMenu(owner);
  expect(menu).toContain('Sign out');
  expect(menu).not.toContain('>Profile</a>');
  expect(menu).not.toContain('>Password</a>');
 });

 it('renders scoped customer navigation and no database details',()=>{const list=listPage([customer]);expect(list).toContain('Customer directory');expect(list).not.toContain(customer.database);const allowed=detailPage(snapshot,owner);expect(allowed).toContain('Prepare license request');expect(allowed).toContain('GTP &lt;test&gt;');expect(allowed).not.toContain(customer.database);const inspector=detailPage(snapshot,{...owner,requesterActors:undefined});expect(inspector).not.toContain('/license-draft');expect(inspector).not.toContain('/requests');});
 it('excludes core and unavailable modules and safely retains form values after invalid submission',()=>{const form=new URLSearchParams('module=repairs&module=core&action=revoke&reference=%22%3E%3Cscript%3Ebad%3C%2Fscript%3E');const html=draftPage(snapshot,owner,form,true);expect(html).toContain('role="alert"');expect(html).toContain('value="repairs" checked');expect(html).toContain('value="preventive_maintenance"');for(const m of ['core','foreign','ambiguous'])expect(html).not.toContain('name="module" value="'+m+'"');expect(html).toContain('value="revoke" selected');expect(html).toContain('&quot;&gt;&lt;script&gt;bad&lt;/script&gt;');expect(html).not.toContain('<script>bad</script>');expect(html).not.toContain(customer.database);});
 it('keeps unsigned requests distinct from recorded execution and hides creation from reviewers',()=>{const html=requestsPage(customer,{...owner,requesterActors:undefined,reviewCustomers:['gtp']},[],new Map(),0);expect(html).toContain('No requests available');expect(html).not.toContain('/license-draft');expect(html).toContain('does not mean a module is currently active');});
 it('shows the minimal Repairs comparison without implying witnessed acceptance or changing scope',()=>{
  const required=['core','modules','maintenance_requests','work_orders','repairs'].map(code=>({...base,code,core:code==='core'||code==='modules',vendorAuthorized:true,licensed:true,operational:code!=='repairs'}));
  const html=detailPage({...snapshot,modules:required},{...owner,requesterActors:undefined});
  expect(html).toContain('Minimal Repairs readiness');expect(html).toContain('Customer activation required');expect(html).toContain('not a customer contract');expect(html).toContain('not verified by this comparison');expect(html).not.toContain('/license-draft');
  expect(detailPage({...snapshot,modules:required.map(m=>({...m,operational:true}))},owner)).toContain('Matches minimal baseline');
 });

});
