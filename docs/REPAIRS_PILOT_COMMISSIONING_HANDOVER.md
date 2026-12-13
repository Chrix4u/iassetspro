# Repairs pilot: commissioning handover — 2026-12-07

## Certified software and remaining operational gates

The standard dynamic module installation is the recommended configuration for the engineer's pilot. Use `full` deployment profile with only Core, Module Management, Repairs, Maintenance Requests and Work Orders operational. Assets, Inventory, Tools and PM are not required for the manual-machine corrective lifecycle. Add them only when contracted and accepted. The fixed `repairs-pilot` ceiling is an optional distinct contract, not required for ordinary dynamic licensing.

The exact candidate d61628125b739fa372a7538f98fbb25faace7ac6 passed all 11 checks in [CI 47727416326](https://github.com/Chrix4u/iassetspro/actions/runs/47727416326), including the actual packaged vendor console, restricted PostgreSQL reader, receipt-bound approval and replay denial, guarded dedicated database bootstrap, fresh-company commissioning and Repairs browser acceptance. The candidate was squash merged as 3ef39521b82144b1528f100540d310ccecc913e0. Its main-branch CI and deployment passed (47731246302 / 47732617616). Subsequent PM/reporting revisions have also passed release gates; verify the exact current production revision before commissioning. The prior production revision bda4ff5859a20ef29491617c9c6828af3261e67f passed main CI 47727227877 and deployment 47729003144. No new customer was created during this handover.

## Installation decision and commissioning order

| Gate | Responsible party | Evidence / action |
|---|---|---|
| Software acceptance | Development | Passed isolated CI, including standalone Repairs and module on/off tests. Verify exact deployed SHA. |
| Pilot contract and company identity | Lightworld and pilot company | Named legal company, contracted modules, designated company admin and acceptance engineer; do not publish credentials or identity records in Git. |
| Dedicated infrastructure | Authorized VPS operator | Separate database/owner, app and cache, hostname/TLS, protected storage and recovery; see the [customer installation preflight](CUSTOMER_INSTALLATION_PREFLIGHT.md), deployment guide and database bootstrap. Do not reuse engineering operational data. |
| First administrator | Pilot company administrator | Complete first-admin and company setup through a private access path before public availability. |
| Vendor entitlement | Authorized vendor operators | Provision non-interactive audit identity, review exact contract and preview digest, approve and grant the three operational Repairs modules. Use the receipt-bound signed workflow, offline reviewed-handoff preparation and separate company activation. |
| Operational commissioning | Pilot administrator | Activate only contracted modules in Settings → Modules. Verify ordinary-user navigation and direct denied APIs. |
| Witnessed pilot | Engineer and company staff | Execute the manual-machine corrective lifecycle and sign actual evidence. |
| Recovery | Infrastructure operator | Restore the dedicated database and attachments to an isolated environment; verify independent offsite recovery and rollback. |
| Vendor console host | Authorized VPS operator | Dedicated non-login OS account, certified separate runtime, restricted database inspection login, approved operator registry and private access. Previous connector refused host account creation; do not bypass it. |

## Witnessed standalone Repairs test

1. Sign in as the company administrator, check the only operational modules are Core, Module Management, Repairs, Maintenance Requests and Work Orders. Establish plant and named role assignments. Do not enable PM, Assets, Inventory or Tools to compensate for a defect.
2. Requester selects the plant, manually enters the real machine name and reports a fault at machine level. Verify the saved request and its history. No asset or part registration is required.
3. Supervisor approves the request; planner converts it to a corrective work order and assigns a technician. Confirm the machine name remains intact, and PM order types are unavailable.
4. Technician starts, records work and time, submits completion with actual permitted evidence; supervisor verifies and planner closes. Record real work order and request references, role names, time and acceptance evidence. No inventory custody is claimed in this minimal configuration.
5. Verify desktop/mobile navigation, excluded module direct links/APIs, unauthorized cross-plant access and closed-order protections. Exercise an explicitly approved license activation/deactivation only in an isolated acceptance environment; leave contracted pilot entitlements intact.
6. Sign the acceptance record and attach independent recovery evidence. If a machine or stock measurement is not available, mark the applicable test not witnessed. Do not use AI-generated anatomy as manufacturer-certified data.

For an integrated Repairs pilot including Assets, Inventory and Tools, use the existing manual role-based checklist and physically verify material/tool issue, use, waste, returns, custody reconciliation and cost evidence. Part-level PM, genuine OEM drawings/CAD and engineer-approved limits remain separate engineering acceptance items. Do not advertise full plant acceptance based on synthetic CI.

## Documentation

- [Module-specific installation](MODULE_SPECIFIC_INSTALLATION.md)
- [Optional fixed Repairs-only ceiling](REPAIRS_ONLY_PILOT_INSTALLATION.md)
- [Dedicated database bootstrap](CUSTOMER_DATABASE_BOOTSTRAP.md)
- [Vendor entitlement operations](VENDOR_ENTITLEMENT_OPERATIONS.md)
- [Private vendor console](VENDOR_OPERATOR_CONSOLE.md) and [host service contract](../ops/vendor-console/README.md)
- [Role-based manual UAT](REPAIRS_MANUAL_UAT_CHECKLIST.md)

This record certifies software evidence, not the existence of a named live pilot, a commissioned operator account, automated infrastructure allocation, or real-machine acceptance. Keep these gates open until independently verified.

## Minimal Repairs readiness comparison
The customer module overview in the private vendor console compares the observed catalog with Core, Module Management, Maintenance Requests, Work Orders and Repairs. It distinguishes missing/unavailable modules, owner license requirements, licensed modules awaiting customer activation, additional active modules and ambiguous observations. An extra active module is a deviation from the minimal baseline, not proof of a contract violation. This read-only panel is visible within the existing customer inspection scope and grants no license request or activation privilege. The result does not certify real user sessions, disabled route/API isolation, physical machine acceptance, or independent recovery. Use the witnessed steps above before signing the pilot.

## Customer activation confirmation

For a dynamic full-profile installation, open Settings → Module Activation (\`/#/settings-modules\`) as the authorized customer administrator. Activate only the already licensed Repairs module. The switch waits for the server response and checks the actual catalog before reporting success; catalog failures are not presented as an empty entitlement list. A fixed repairs-pilot profile is owner-managed and does not grant this activation action. The isolated standalone browser test now rehearses the inactive Repairs → authorized activation → corrective work-order closure sequence; production activation and witnessed physical acceptance remain separate.

## Basic machine registration for standalone Repairs (candidate)
After certification and deployment of this feature, open Maintenance Requests or Work Orders and expand **Machine register & repair history**. The authorized company administrator selects **Register machine** and enters the approved machine name, unique code, plant and optional location. No full Assets activation, assembly, subassembly, part, meter, or PM schedule is required. Requesters and planners select the registered machine in their respective create forms. A corrective order carries the same asset ID and planned dates; machine-specific history filters use the normal authorized lists. Manual names remain supported when a machine has not yet been registered. The standard Assets and component APIs remain subject to their original licenses. Verify the real machine codes and witnessed lifecycle with GTP before recording acceptance.
