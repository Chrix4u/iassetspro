import {test,expect} from '@playwright/test';
import {signIn,openPage} from './helpers/strict-platform';

// These tests deliberately intercept synthetic API fixtures. A claimed service
// worker can bypass Playwright route interception; leave real offline coverage
// to the separate service-worker and offline workflow tests.
test.use({serviceWorkers:'block'});

test('production rejection prompt validates input and preserves cancellation before sending a review',async({page,request})=>{
 await signIn(page,request);
 // Synthetic browser-only record: never write a real production entry.
 const fixture={id:'dialog-fixture',assetId:'fixture-machine',shiftTemplateId:'fixture-shift',productionDate:new Date().toISOString(),outputQuantity:100,defectiveQuantity:2,startDelayMinutes:0,productCode:'TEST',unit:'yards',targetQuantity:100,notes:null,availableMinutes:480,breakMinutes:0,repairMinutes:0,inputDeliveryMinutes:0,changeoverMinutes:0,startupCleaningMinutes:0,otherMinutes:0,preventiveMinutes:0,status:'submitted',reviewNote:null,meterReadingId:null,assetMeterId:null,runtimeMeterId:null,runtimeCounterHours:null,runtimeEvidence:null,runtimeMeterReadingId:null,recordedById:'fixture-operator',asset:{name:'Dialog fixture machine',assetTag:'DIALOG-FIXTURE'},shift:{name:'Day'},recordedBy:{fullName:'Fixture operator'},reviewedBy:null};
 const reviews:unknown[]=[];
 let native=0,recordLoads=0,reportLoads=0;
 page.on('dialog',async dialog=>{native++;await dialog.dismiss();});
 await page.route(url=>url.pathname==='/api/production-surveys',route=>{recordLoads++;return route.fulfill({json:{success:true,data:[fixture]}});});
 await page.route(url=>url.pathname==='/api/production-surveys/report',route=>{reportLoads++;return route.fulfill({json:{success:true,data:[]}});});
 await page.route('**/api/production-surveys/dialog-fixture/review',async route=>{
  reviews.push(route.request().postDataJSON());await route.fulfill({json:{success:true,data:{}}});
 });
 await openPage(page,'production-survey','Production Survey & PM Usage');
 await expect.poll(()=>recordLoads,{message:'Synthetic production record route must be intercepted'}).toBeGreaterThan(0);
 await expect.poll(()=>reportLoads,{message:'Synthetic production report route must be intercepted'}).toBeGreaterThan(0);
 const row=page.getByRole('row').filter({hasText:'Dialog fixture machine'});
 await expect(row).toBeVisible();
 const reject=row.getByRole('button',{name:'Reject',exact:true});
 await reject.click();
 const dialog=page.getByRole('dialog',{name:'Reject production entry?'});
 await expect(dialog).toBeVisible();
 const input=dialog.getByLabel('Rejection reason');
 await expect(input).toBeFocused();
 await expect(dialog.getByRole('button',{name:'Reject entry',exact:true})).toBeDisabled();
 await input.fill('   ');
 await expect(dialog.getByRole('button',{name:'Reject entry',exact:true})).toBeDisabled();
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 expect(reviews).toHaveLength(0);
 await reject.click();
 await expect(input).toHaveValue('');
 await input.fill('Check the signed production worksheet');
 await input.press('Enter');
 await expect.poll(()=>reviews.length).toBe(1);
 expect(reviews[0]).toEqual({action:'reject',note:'Check the signed production worksheet'});
 await expect(dialog).toHaveCount(0);
 expect(native).toBe(0);
});

test('historian success alert uses the branded modal and returns focus after dismissal',async({page,request})=>{
 await signIn(page,request);
 let native=0,submitted=0;
 page.on('dialog',async dialog=>{native++;await dialog.dismiss();});
 await page.route('**/api/historian/downsample',async route=>{
  if(route.request().method()==='POST'){submitted++;return route.fulfill({json:{success:true,data:{sourcesProcessed:3}}});}
  return route.continue();
 });
 await openPage(page,'historian-dashboard','Historian Dashboard');
 await page.getByRole('tab',{name:'Policies',exact:true}).click();
 const trigger=page.getByRole('button',{name:'Run Job',exact:true});
 await trigger.click();
 const modal=page.getByRole('alertdialog',{name:'Downsampling complete'});
 await expect(modal).toContainText('3 sources processed.');
 await expect(modal.getByRole('button',{name:'Done',exact:true})).toBeFocused();
 await modal.getByRole('button',{name:'Done',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect(trigger).toBeEnabled();
 expect(submitted).toBe(1);
 expect(native).toBe(0);
});
