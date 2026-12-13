import {describe,it,expect} from 'vitest';
import {vendorPageGuide,vendorGuideForPath} from '../vendor-page-guide';
describe('vendor page guide',()=>{
 it('covers operational vendor views without exposing real customer data',()=>{
  for(const path of ['/','/overview','/licensing','/contracts?q=x','/security','/customer/example','/customer/example/license-draft?renew=repairs','/customer/example/requests','/customer/example/requests/abc/review','/commercial','/commercial/customer/example/invoice/abc','/commercial/customer/example/invoice/abc/settlement-draft','/commercial/catalog/price-draft']){
   expect(vendorPageGuide(path),path).toContain('Page Guide');
   expect(vendorPageGuide(path),path).toContain('fictional example');
  }
  expect(vendorGuideForPath('/login')).toBeUndefined();
  expect(vendorPageGuide('/invalid')).toBe('');
  expect(vendorPageGuide('/customer/example/license-draft')).toContain('not a granted or renewed license');
 });
});
