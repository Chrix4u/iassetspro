// Installation entitlement, not a client preference or per-plant tenant switch.
export const REPAIRS_PILOT_MARKER = '__repairs_only_pilot__';
export const REPAIRS_PILOT_MODULES = new Set(['core','modules','assets','maintenance_requests','work_orders','repairs','inventory','tools','vendors','reports','analytics','notifications','downtime','calibration','documents','bom']);
export const REPAIRS_PILOT_PAGES = new Set([
 'dashboard','notifications','asset-categories','assets-machines','assets-hierarchy','assets-bom','assets','asset-detail',
 'maintenance-work-orders','maintenance-requests','create-mr','mr-detail','wo-detail','maintenance-dashboard','maintenance-tools','maintenance-calibration','planner-workbench',
 'repairs-material-requests','repairs-tool-requests','repairs-tool-transfers','repairs-downtime','repairs-completion','repairs-spare-part-returns','repairs-damaged-tools','repairs-analytics','repairs-reports','repairs-detail-report','wo-reports','technician-timesheet','operations-time-logs','operations-checklists',
 'inventory','inventory-items','inventory-categories','inventory-locations','inventory-transactions','inventory-adjustments','inventory-requests','inventory-transfers','inventory-suppliers','inventory-purchase-orders','inventory-receiving',
 'settings-general','settings-users','settings-roles','settings-modules','settings-company','settings-plants','settings-departments','settings-notifications','settings-security','settings-preferences','settings-audit','settings-hierarchy',
]);
export const REPAIRS_PILOT_WORK_ORDER_TYPES = ['corrective','breakdown','emergency'] as const;
export function pilotRepairType(value: unknown): boolean {
 return typeof value==='string'&&(REPAIRS_PILOT_WORK_ORDER_TYPES as readonly string[]).includes(value);
}
export function installationProfile(raw = process.env.IASSETSPRO_DEPLOYMENT_PROFILE): 'full'|'repairs-pilot' {
 if(raw===undefined||raw===''||raw==='full')return 'full';
 if(raw==='repairs-pilot')return raw;
 throw new Error('Invalid IASSETSPRO_DEPLOYMENT_PROFILE');
}
export function isRepairsPilot(): boolean {return installationProfile()==='repairs-pilot';}
export function installationAllowsModule(code:string):boolean{return !isRepairsPilot()||REPAIRS_PILOT_MODULES.has(code.toLowerCase());}
// Default-deny nonessential API roots in the dedicated pilot. Ordinary RBAC,
// plant scopes and module licenses still apply after this entitlement gate.
const PILOT_API_ROOTS = new Set(['auth','setup','health','modules','dashboard','assets','asset-categories','asset-models','bill-of-materials','bom-revisions','component-registry','functional-locations','hierarchy-systems','maintenance-requests','work-orders','repairs','production-records','inventory','tools','suppliers','purchase-orders','receiving-records','calibrations','notifications','users','user','roles','permissions','plants','departments','trades','workers','company-profile','settings','sessions','audit-logs','attachments','files','search','time-logs','checklists','shift-handovers','work-packages','documents','reports','view-bookmarks']);
export function pilotApiAllowed(path:string,method:string):boolean {
 const root=path.split('/')[2];
 if(!PILOT_API_ROOTS.has(root))return false;
 if(root==='modules')return (path==='/api/modules'&&method==='GET')||(path==='/api/modules/renewals'&&['GET','POST','PATCH'].includes(method));
 if(root==='reports')return /^\/api\/reports\/(?:labor-utilization|downtime|repeat-failures)(?:\/|$)/.test(path);
 if(root==='settings')return /^\/api\/settings\/(?:work-order-defaults|smtp-config|smtp-status|test-email|test-sms)(?:\/|$)/.test(path);
 if(root==='assets'&&(/\/ai-generate(?:\/|$)|\/identify-nameplate(?:\/|$)|\/(?:engineering-evidence|engineering-sources|hierarchy-refinement|industrial-analysis|meters|commissioning-readiness|onboard-bulk|setup-review)(?:\/|$)/.test(path)))return false;
 if(root==='component-registry'&&/\/(?:condition|health|inspections|lubrication|maintenance|runtime)(?:\/|$)/.test(path))return false;
 if(root==='work-orders'&&/\/(?:pm-planning-readiness|claim-planning)(?:\/|$)/.test(path))return false;
 return true;
}
