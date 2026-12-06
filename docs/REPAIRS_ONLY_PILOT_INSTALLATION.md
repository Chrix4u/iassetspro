# iAssetsPro — Fixed Repairs-only pilot ceiling (optional)

**Standard company installation:** use [Module-specific installation and company entitlement management](MODULE_SPECIFIC_INSTALLATION.md), including Settings → Modules. This optional fixed ceiling is only for a deployment contract where customer administrators must never change entitlements; it is not the standard licensing mechanism.

**Audience:** Lightworld deployment owner, engineer and pilot company administrator. **Profile:** `repairs-pilot`. **Release status:** candidate until the exact merged revision passes CI, dedicated pilot UAT and deployment verification.

## 1. Product scope

The company uses corrective repairs/RWOP while PM development continues on the engineering installation. Both use the same maintained release artifact and schema; no divergent codebase or deletion of PM code is necessary.

| Area | Pilot entitlement |
|---|---|
| Requests and repair orders | Asset-level requests, supervisor approval, planner conversion, corrective/breakdown/emergency work orders |
| Execution | Assignment, team assistance, time logs, measurements, evidence, rework, verification and closure |
| Materials and tools | Stock, purchasing/receiving, reservation, picking, issuance, usage, returns, reconciliation, refurbishment and tool transfers |
| Dependencies | Core setup, staff/roles, plants, departments, assets, component registry, locations, BOM/spare links, notifications and approved repair reports |
| PM | Hidden and denied: schedules, tasks, templates, triggers, action lists, inspection readings, planning, compliance, calendar and automated PM generation |
| Other product modules | Denied by default unless a supporting dependency is expressly allowed; AI, predictive work orders, digital twins, production, quality and safety are excluded |

The existing vendor licensing, company activation, RBAC and plant boundaries remain in force. A permitted module must still have a valid license and company activation. The profile never grants licenses or permissions.

## 2. Company isolation and entitlement ownership

The current module registry selects a company-wide default record; it is not a tenant-scoped licensing system. A pilot must be a dedicated company installation, not a plant in the existing shared database. Give each company its own hostname/HTTPS, application runtime and port, PostgreSQL database and restricted role, isolated Redis/job queues, protected attachment/evidence storage, secrets, logs and backup repository. Do not clone production PM history or another customer's records. The deployment owner controls the protected environment and service configuration; a customer web administrator cannot change the profile. A host administrator who can alter code or environment is outside this application-level boundary. Do not present the profile as cryptographically tamper-proof licensing or multi-tenancy.

## 3. Provision and activate

1. Select the exact certified GitHub release and checksum. Follow `VPS-DEPLOYMENT-GUIDE.md` for immutable artifact deployment, migration, canary health and rollback. Use company-specific paths rather than the shared engineering service names.
2. Provision the dedicated database, cache, storage and TLS. Run the release migrations before startup. Seed approved reference/RBAC/transition data only; never demo or UAT fixtures. Provision valid licenses and active company module records for repairs, maintenance_requests, work_orders, assets, inventory, tools, reports and agreed dependencies. Review license validity; do not re-run the reference seed on customer data as a license shortcut.
3. Set the following in the deployment-owned **server runtime environment** (not a NEXT_PUBLIC variable, URL parameter or browser setting):

```env
IASSETSPRO_DEPLOYMENT_PROFILE=repairs-pilot
```

4. Apply the same profile to every company web process, worker and canary. Keep the engineering installation at `full` (the unset default is also full). Do not install the host PM watchdog for the pilot. Leave the pilot PM cron secret unset; even a configured secret cannot authorize excluded routes. The updated watchdog reads the profile before trying to call a PM endpoint.
5. Start the tested application. A startup check refuses databases containing PM schedules, PM assignments, PM-linked work orders or non-repair order types. If startup refuses, investigate the selected database and isolation; never delete or relabel history to satisfy this check.
6. Verify public and private health against the intended SHA. Complete first-admin setup with a strong unique password. Configure company, plant, department, trade, location, named users, roles, assets, stock and tools. Apply least privilege. The customer admin manages operational setup, not entitlements.
7. Complete the acceptance procedure below before exposing the customer service. Record the release SHA, CI run, profile, backup/restore evidence and approval date. Health alone does not certify the pilot.

## 4. Implementation map

| Layer | Enforcement |
|---|---|
| Deployment profile | `src/lib/installation-profile.ts`: explicit module/page/API/type allowlists, unknown profile rejected |
| Startup | `src/lib/installation-profile.server.ts` and `src/instrumentation.ts`: refuse incompatible historical data; no deletes or conversions |
| License resolution | `src/lib/module-access.ts`, `src/lib/module-access.server.ts`, `/api/modules`: effective operational state limited to the permitted modules; hidden catalog entries omitted |
| Client | Navigation store and page-access contract govern the existing sidebar, mobile navigation, command palette and direct hash routes; shared asset/work-order/convert/planner controls exclude PM |
| API | `src/proxy.ts` rejects nonpilot routes before executing handlers, including trusted cron routes. Normal license/RBAC/plant checks still apply. PM assignment/task/guide/automation routes also gain module checks in full mode |
| Entitlement mutation | Module update and ensure-repairs paths refuse pilot writes, even for web admins |
| Shared order paths | List, create, update and request conversion restrict order types to corrective, breakdown and emergency |
| Automation | PM scheduler, queue runner and host watchdog stop or skip PM operations |
| Release gate | Isolated CI database, dedicated pilot entitlement tests and existing full corrective lifecycle test; full-product suite remains independent |

The client is not the security boundary. Modifying local storage, links or role permissions cannot grant access to excluded server APIs. The pilot intentionally excludes broad integration paths (including generic v1/mobile/sync and AI routes) until separately certified. The supported first pilot client is the responsive web application; native/offline clients require additional acceptance. Shared JavaScript bundles can still contain full-product code.

## 5. Acceptance matrix

Run against the isolated pilot environment with authorized test fixtures. Customer physical acceptance must use actual approved machine and stock records, not fabricated readings or inventory movements.

| Test | Expected outcome |
|---|---|
| Admin and planner login | Repairs and licensed dependencies visible; PM and excluded module registry entries absent |
| Desktop/tablet/mobile navigation | No PM menu, draft queue or PM create option; repair views usable |
| Direct PM deep links | No PM workspace rendered |
| Authenticated PM API reads/writes | HTTP 403; no PM data or side effects, including assignment/task/guide/automation routes |
| Admin attempts module activation | HTTP 403; installation entitlement unchanged |
| Direct preventive/predictive order creation or conversion | Rejected; no excluded work order created |
| Trusted cron request | HTTP 403; no PM enqueue, worker execution or watchdog fallback |
| Requester reports machine fault | Correct asset and plant; no required part target |
| Supervisor approves; planner converts/assigns | Corrective order inherits asset and authorized team |
| Technician executes; supervisor/store approve tools and materials | Resource authorization, time/evidence and reserve/pick/issue custody preserved; no double stock deduction |
| Technician declares usage and return; store reconciles | Quantities conserved, serviceable/damaged return handled correctly, replay does not rewrite closure |
| Supervisor verifies, planner closes; export report | Closed work order, immutable history and authoritative cost/custody reports |
| Cross-plant access | Existing RBAC/plant isolation rejects unauthorized actions |
| Recovery | Dedicated backup restores verified repair history and restricted profile, with compatible rollback artifact |

Automated evidence: `scenario-a-single-tech.spec.ts` runs the complete corrective lifecycle with the pilot profile. `scenario-cd-repairs-pilot-entitlement.spec.ts` tests actual admin/planner/cron denials, repair creation and browser access. The CI fixture deliberately licenses and enables PM to prove the profile overrides the registry. Unit tests exercise startup refusal, allowlists, scheduler and worker. Do not treat a queued CI run as a pass. Customer physical acceptance remains separate.

## 6. Later enable PM without losing repair history

After engineer and company approval, certify a full-profile release. Schedule a company-specific maintenance window; quiesce only its app/workers, verify backup and rollback, preserve the database and evidence. On a protected canary or maintenance environment, review the company's approved module licenses and activation states before making the full profile available. Set `IASSETSPRO_DEPLOYMENT_PROFILE=full` and restart the same installation. This removes the pilot ceiling; it does not grant licenses. Activate only contracted modules (including PM when authorized). Keep unrelated products disabled. Confirm closed repairs, custody, costs and reports remain intact.

Commission verified part hierarchy, PM task library, limits, time/day and meter schedules, roles and automation. Enable the company-specific scheduler/watchdog only after engineering approval, and execute full acceptance before reopening access. Record release, approvals and entitlement change. Returning to `repairs-pilot` after PM records exist is intentionally refused; do not erase records. A rollback requiring pre-activation data restore needs explicit company authorization, verified backups and reconciliation of post-backup changes. Never use a pre-profile binary as the restricted pilot rollback.

## 7. Support and handover

- Missing repair feature: check profile, vendor license dates, effective company activation, RBAC and plant permissions. Do not broaden the profile to troubleshoot.
- PM API 403 in pilot: expected. Do not elevate the account or bypass authorization.
- Startup refusal: verify database identity and history; use the correct separate database.
- Stale navigation: verify all services use the same profile and reload the authenticated browser; server denial is authoritative.
- Upgrade: preserve company configuration, data, evidence, secrets, tested rollback and backups; verify entitlement and repair workflow after deployment.

The release register must include the approved SHA, CI and pilot test result, artifact checksum, company hostname, non-secret database identity, profile, recovery evidence, acceptance owner and date. This guide does not assert that a named customer installation has already been created.
