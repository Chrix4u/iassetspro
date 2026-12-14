# Module-specific installation and company entitlement management

**Standard installation:** one maintained iAssetsPro release per company environment; use the Lightworld owner entitlement workflow for licensing, and customer Settings → Module Activation for activation only. Do not create product forks or set the Repairs-only deployment profile for a company that needs on-demand activation. The optional fixed `repairs-pilot` ceiling is a separate restricted-installation mechanism, not the normal administration workflow.

## Authority and state

Core and Module Management cannot be disabled. Assets, Maintenance Requests, Work Orders, Repairs, PM, Inventory, Tools and other operational modules are optional. Vendor authorization and its validity dates, the company license, company activation, role permissions and plant scope must all permit access. The system owner alone grants, renews and revokes vendor and company licenses through reviewed vendor operations. The customer installation administrator (`admin`) and delegated `modules.manage` users can only activate or deactivate already licensed modules. The historical `modules.activate` permission conveys no licensing authority. Customer roles cannot extend validity or change the license. The owner console prepares unsigned requests; independent approval and privileged execution remain required.

| State | Operator visibility and API |
| --- | --- |
| No valid license | Unavailable |
| Licensed, not activated | Unavailable |
| Licensed and activated | Available subject to permissions and dependencies |
| Deactivated | Hidden, no operational access, data retained |
| License revoked | Deactivated atomically; relicensing does not automatically activate |
| Core | Always available to authorized users |

Only valid owner-licensed modules and control-plane core modules are visible to customer activation managers, including licensed but inactive modules. Unlicensed optional modules are omitted from the customer catalog. Ordinary users receive only operational entries from the registry. Do not interpret this catalog as an operational workspace. License and activation writes are audited and serialized; they no longer delete duplicate company records. Foreign company entitlements are not borrowed. Ambiguous historical records require review.

## Set up the engineer's Repairs pilot

1. Provision a separate company database, application, storage, cache, hostname, secrets and backup. Use the standard profile (`full` or unset) with verified vendor entitlements. Do not copy another company's operational data.
2. Have the Lightworld system owner grant the agreed operational module licenses. In customer Module Activation, switch on Assets, Maintenance Requests, Work Orders and Repairs if licensed; enable Inventory and Tools if issuing resources, BOM for registered spare links, Reports for approved reports, Notifications and other explicitly required dependencies. Leave PM Schedules and unrelated optional modules inactive. Inventory and tool custody are cross-module workflows, not automatic grants.
3. Verify the licensed/active counts against the server response. As the requester, supervisor, planner, technician and storekeeper, check only the permitted navigation, create an asset-level request, approve, convert, assign, execute, issue and reconcile resources, verify and close. The exact permitted set depends on contracted workflows and role permissions.
4. Attempt direct disabled-module routes, APIs, PM creation and trusted PM cron. Require server denial, not just hidden menus. Confirm no new PM jobs, and no changes to historical data. Test a second optional module and restore its previous activation state in a disposable environment.
5. When ready for PM, obtain an owner-issued license if needed, then activate it on the same company installation, commission engineering-verified parts, meters and task library, then certify PM execution. No database replacement, new binary or product fork is required. Review any queued/due historical work before reactivation.

## Standalone Repairs without Asset Register or Inventory

For a minimal Repairs installation, activate Repairs, Maintenance Requests and Work Orders plus the always-on Core and Module Management. Leave Assets, Inventory, Tools and PM inactive. Requesters can enter the machine/asset name manually (not a part) or select a registered machine through the limited Repairs machine picker. Company administrators may register a machine directly in the request or corrective work order form with name, unique code, active plant and optional location. Basic records use the existing asset identity table and a dedicated Repair machines category; no hierarchy, technical links, meters, financial data or PM permissions are granted. Linked requests and orders retain the same asset identity for future reporting and engineering commissioning. The Maintenance Requests and Work Orders lists provide a machine-register panel with exact identity filtering and paginated role/plant-scoped repair history. The full Assets module and APIs remain unavailable. Supervisor approval, planner assignment, technician labor and completion, supervisor verification and planner closure remain the intended workflow. Integrated stock, tools, BOM, asset history and part-level PM are not available in this configuration. Do not claim inventory custody or stock accounting for manually recorded repairs. Enable the relevant modules when the company needs these functions; a previously entered manual asset name does not automatically establish a verified asset registry link.

The dedicated standalone acceptance case runs on a separate CI database and Redis logical database with the normal dynamic profile, not the fixed pilot ceiling. It checks the live activation, deactivation, revocation and relicensing lifecycle, ordinary-user catalog filtering, disabled APIs, desktop/mobile manual-machine entry and the corrective lifecycle through closure. Treat the combination as a candidate until the exact-head CI result and deployed canary have been verified.

## Enforcement implemented in this candidate

- `module-access.ts` and `module-access.server.ts` determine the effective state. Module catalog exposes the computed licensed and operational flags. The page-access contract and lazy PageSwitcher prevent navigation/render/import of denied page components; the shell refreshes registry on login, focus and every 30 seconds. The API check remains authoritative immediately after a committed change.
- `modules/[id]/route.ts` accepts only activation/deactivation via isEnabled, denies customer license mutation, validates owner-issued license validity, protects core and locked modules, and audits activation. The reviewed vendor transaction alone grants or revokes both license levels; revocation disables activation atomically. A license grant alone does not reactivate a revoked module. The existing Settings page refreshes from authoritative state instead of optimistic local-only toggles.
- `proxy.ts` extends module ownership to PM assignment/task/guide/automation, purchasing/receiving, safety/quality, telemetry and twin subroutes, and checks PM/predictive work-order subresources by type. Shared work-order list/create filters enforce disabled PM/predictive entitlement. Shared asset detail avoids querying disabled PM/twin/IoT relations and disabled request/order lists. Shared tabs and selected PM/predictive options follow module state.
- PM scheduler and worker check live PM entitlement before queueing or requesting execution. The trusted cron API gate is still required. The scheduler's lightweight control-plane timer can remain present to observe later activation; a deactivated module does not enqueue or execute PM ticks. A transaction already in progress is not retroactively cancelled by deactivation; use a controlled maintenance window for a live module with in-flight work.
- Shared bundles, database schema and already downloaded browser code may contain inactive modules. This is runtime entitlement/lazy rendering, not physically removing every byte of disabled code. Offline snapshots and all secondary integrations must be separately audited before certifying complete isolation. The fixed installation ceiling is not a replacement for these dynamic gates.

## Acceptance and release

Require focused module-policy and mutation tests, full CI, isolated browser test that toggles existing valid module licenses/activations, and deployed canary. Do not change live production entitlement while performing software acceptance. Review shared reports, search, notification payloads, all API aliases and background services for residual cross-module leakage. Record approved module combinations, evidence, and the tested revision. A candidate or partial API inventory does not establish universal module isolation.

### Engineering API alias boundary

The Digital Twin entitlement is also required on versioned digital-twin APIs, Smart Anatomy model and scan APIs, reliability engineering and simulation endpoints. Existing role and plant authorization remain mandatory; neither an administrator nor a direct endpoint bypasses module deactivation. The standalone CI scenario probes these aliases.

The obsolete `/api/modules/ensure-repairs` bootstrap endpoint is retired: it cannot create, grant or activate a license. Provision new company catalogs through authorized deployment workflows, not browser requests. Existing entitlements are untouched.

### Vendor provisioning foundation

See [Vendor entitlement administration](VENDOR_ENTITLEMENT_OPERATIONS.md) for the proposed root-owned preview/apply operator workflow. The implementation separates vendor grant/revocation from company activation and requires company and actor verification, reviewed state digest and atomic audit. The private browser console supports scoped inventory, unsigned requests and execution evidence; it does not directly apply licenses or hold signing keys. See the current commissioning handover.

### Upgrade-safe licensing

The deployment reference/RBAC refresh updates catalog metadata, not commercial entitlements. New optional modules start unlicensed and inactive. Existing vendor flags, validity, license keys and company activation records are preserved. A fresh installation starts with Core and Module Management only; after first-admin and company setup, the system owner grants contracted modules and the customer activates them. Never use demo seeds to commission a customer. The clean constants bootstrap checks its operational-data invariant before reference writes. Required CI exercises the actual PostgreSQL refresh and a separately migrated fresh installation. Previous release refreshes may have changed entitlement state; reconcile it with the actual customer contract before commissioning rather than guessing or resetting existing licenses.

The fresh-company acceptance case uses a separate newly migrated database and cache, actual first-admin setup, authenticated company-profile setup, vendor grant with exact reviewed digest and separate customer activation. It verifies that the original three operational Repairs modules can be commissioned without Assets, Inventory, Tools, PM or Digital Twin. The fixture is CI-only and cannot create a real customer installation. A named customer, approved entitlements and a dedicated deployment environment are still required for production commissioning.

A candidate guarded database initialization tool is documented in [Dedicated customer database bootstrap](CUSTOMER_DATABASE_BOOTSTRAP.md). It initializes only a separately allocated empty customer database; it does not yet automate infrastructure allocation or replace the existing witnessed commissioning gates.

Current verified software evidence and actual commissioning requirements: [Repairs pilot commissioning handover](REPAIRS_PILOT_COMMISSIONING_HANDOVER.md).

## Assets-enabled Repairs configuration (GTP requested)
Use Core, Module Management, Assets, Maintenance Requests, Work Orders, Repairs and Reports as the proposed machine-centric installation. Owner-issued Assets and Reports entitlements and separate customer activation are required; this change does not grant or activate production licenses. Keep PM, Inventory, Tools and other unrequested modules inactive. The same asset IDs are used by the limited Repairs register and full Assets, so existing registered machines and repair history are not duplicated on activation. Select a top-level machine for repairs; diagnostic component links remain optional. The request/work-order forms search the registered machine list; the detailed report and its Excel export carry the same exact assetId, plant and other filters. Lifecycle, execution, technician, materials and downtime PDF/JSON handlers honor the machine filter. Plant-wide tool transfer reports explicitly reject a machine filter because transfers cannot be attributed to a machine from the schema. The isolated acceptance scenario enables Assets and Reports, checks identity retention and machine-filtered reporting, and confirms PM stays unavailable. Production licensing remains a separate approved operation.
