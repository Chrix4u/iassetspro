import {afterEach,describe,expect,it,vi} from 'vitest';
import {installationProfile,isRepairsPilot,pilotApiAllowed,pilotRepairType,REPAIRS_PILOT_MARKER,REPAIRS_PILOT_MODULES,REPAIRS_PILOT_PAGES} from '@/lib/installation-profile';
import {isSystemModuleOperational,buildOperationalModuleSet,type SystemModuleState} from '@/lib/module-access';
import {pageModuleIsEnabled,PAGE_MODULES} from '@/lib/page-access';
const row=(code:string):SystemModuleState=>({code,isCore:false,isSystemLicensed:true,validFrom:null,validUntil:null,companyModules:[{companyId:'__default__',isActive:true,isEnabled:true,licensedAt:new Date()}]});
afterEach(()=>vi.unstubAllEnvs());
describe('deployment-owned Repairs pilot entitlement',()=>{
 it('defaults to full and rejects unknown values instead of silently unlocking features',()=>{
  vi.stubEnv('IASSETSPRO_DEPLOYMENT_PROFILE','');expect(installationProfile()).toBe('full');
  expect(isRepairsPilot()).toBe(false);expect(()=>installationProfile('typo')).toThrow();
 });
 it('masks even fully licensed PM and other nonpilot modules without granting unlicensed dependencies',()=>{
  vi.stubEnv('IASSETSPRO_DEPLOYMENT_PROFILE','repairs-pilot');
  expect(isSystemModuleOperational(row('pm_schedules'))).toBe(false);
  expect(isSystemModuleOperational(row('production'))).toBe(false);
  expect(isSystemModuleOperational({...row('repairs'),isSystemLicensed:false})).toBe(false);
  expect([...buildOperationalModuleSet(['repairs','assets','pm_schedules','quality'].map(row))]).toEqual(['repairs','assets']);
 });
 it('hides all nonpilot page aliases and controls even if the client module set otherwise allows them',()=>{
  const set=new Set([...REPAIRS_PILOT_MODULES,REPAIRS_PILOT_MARKER,'pm_schedules','production']);
  for(const page of Object.keys(PAGE_MODULES).filter(p=>!REPAIRS_PILOT_PAGES.has(p)))expect(pageModuleIsEnabled(page,set),page).toBe(false);
  for(const page of ['maintenance-work-orders','maintenance-requests','planner-workbench','repairs-material-requests','repairs-tool-requests','repairs-reports','inventory-items','asset-detail','settings-modules'])expect(pageModuleIsEnabled(page,set),page).toBe(true);
  expect(pageModuleIsEnabled('pm-schedules',new Set(['pm_schedules','assets']))).toBe(true);
 });
 it.each(['/api/pm-assignments','/api/pm-tasks','/api/pm-templates','/api/pm-triggers/evaluate','/api/pm-guide','/api/pm-automation/status','/api/pm-schedules/check-due-cron','/api/pm-inspections','/api/work-orders/abc/pm-planning-readiness','/api/work-orders/abc/claim-planning','/api/assets/ai-generate','/api/assets/onboard-bulk','/api/assets/abc/meters','/api/component-registry/abc/inspections','/api/ai/copilot','/api/v1/work-orders','/api/sync','/api/admin','/api/backups','/api/production-orders','/api/reports/maintenance'])('denies hidden route %s for reads and writes',(path)=>{
  expect(pilotApiAllowed(path,'GET')).toBe(false);expect(pilotApiAllowed(path,'POST')).toBe(false);
 });
 it('keeps the necessary repairs paths while refusing even administrator entitlement changes',()=>{
  for(const path of ['/api/modules','/api/assets','/api/maintenance-requests','/api/work-orders/abc','/api/work-orders/abc/materials','/api/repairs/material-requests/reconcile','/api/repairs/tool-requests','/api/repairs/reports/xlsx','/api/purchase-orders','/api/shift-handovers/abc/confirm'])expect(pilotApiAllowed(path,'GET'),path).toBe(true);
  expect(pilotApiAllowed('/api/modules/abc','PATCH')).toBe(false);
  expect(pilotApiAllowed('/api/modules/ensure-repairs','POST')).toBe(false);
  expect(pilotApiAllowed('/api/modules/renewals','GET')).toBe(true);
  expect(pilotApiAllowed('/api/modules/renewals','POST')).toBe(true);
  expect(pilotApiAllowed('/api/modules/renewals','PATCH')).toBe(false);
  expect(pilotApiAllowed('/api/modules/renewals/anything','POST')).toBe(false);
  for(const type of ['corrective','breakdown','emergency'])expect(pilotRepairType(type)).toBe(true);
  for(const type of ['preventive','predictive','inspection','project','other',null])expect(pilotRepairType(type)).toBe(false);
 });
});
