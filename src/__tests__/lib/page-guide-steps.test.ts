import {existsSync,readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {PAGE_GUIDES} from '@/lib/page-guides';
import {getPageGuideSteps} from '@/lib/page-guide-steps';

describe('step-specific page guides',()=>{
 it('supplies instructions, fields, actions and distinct examples for every navigation step',()=>{
  for(const [page,guide] of Object.entries(PAGE_GUIDES)){
   const steps=getPageGuideSteps(page,guide);
   expect(steps.length,page).toBeGreaterThanOrEqual(3);
   expect(new Set(steps.map(s=>s.example)).size,page).toBe(steps.length);
   for(const step of steps){
    expect(step.title,page).not.toBe('');
    expect(step.instruction,page).not.toBe('');
    expect(step.fields.length,page).toBeGreaterThan(0);
    expect(step.fields.every(f=>f.label&&f.description&&f.value),page).toBe(true);
    expect(step.controls.length,page).toBeGreaterThan(0);
    expect(step.controls.every(c=>c.label&&c.description),page).toBe(true);
    expect(step.outcome,page).not.toBe('');
   }
  }
 });
 it('explains exact reporting choices and uses different examples while changing steps',()=>{
  const weekly=getPageGuideSteps('weekly-records',PAGE_GUIDES['weekly-records']);
  const reports=getPageGuideSteps('weekly-reports',PAGE_GUIDES['weekly-reports']);
  expect(weekly.some(s=>s.controls.some(c=>c.label==='Save Draft'))).toBe(true);
  expect(weekly.some(s=>s.fields.some(f=>f.label.includes('DT-E')))).toBe(true);
  expect(reports.some(s=>s.controls.some(c=>c.label==='Apply filters'))).toBe(true);
  expect(reports.some(s=>s.controls.some(c=>c.label==='Reset filters'))).toBe(true);
  expect(reports.some(s=>s.example.includes('84.21%'))).toBe(true);
 });
 it('binds priority screenshot steps only to checked-in synthetic captures',()=>{
  for(const base of ['actual-weekly-records','actual-report-filters','actual-asset-register','actual-asset-create']){
   for(const size of ['desktop','mobile']){
    const path=`public/help/screenshots/${base}-${size}.webp`;
    expect(existsSync(path),path).toBe(true);
    expect(readFileSync(path).subarray(8,12).toString(),path).toBe('WEBP');
   }
  }
  expect(existsSync('public/help/screenshots/actual-report-results-desktop.webp')).toBe(true);
 });
 it('places a permanent Close control before Previous and Next',()=>{
  const view=readFileSync('src/components/shared/PageGuide.tsx','utf8');
  const footer=view.split('footer={')[1].split('data-testid="page-guide-content"')[0];
  expect(footer).toContain('data-testid="page-guide-close"');
  expect(footer.indexOf('page-guide-close')).toBeLessThan(footer.indexOf('Previous'));
  expect(footer.indexOf('Previous')).toBeLessThan(footer.indexOf("'Next'"));
 });
});
