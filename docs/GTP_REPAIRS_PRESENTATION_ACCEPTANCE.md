# GTP Repairs: management presentation acceptance gates

This checklist is for an isolated test database first, then customer acceptance
with approved GTP records and role holders. Passing CI does not itself certify
physical custody, physical machine identities or actual staff qualifications.

## Commissioning inputs (customer-owned)

- Plant, departments, functional locations and hierarchy definitions; machine
  codes, names, category, location and component structure. Only top-level active
  assets are weekly production machines. Review hierarchy recoding previews.
- Approved spare-part item codes, units, stock quantities, values and stores.
- Physical tool codes, quantities, conditions, calibration requirements and dates.
- Technician identities, actual primary trades and additional verified skills;
  authorized supervisors, planners, storekeepers, tool attendants, Production
  Manager and Plant Manager, with appropriate plant grants.
- Record the physical inventory and custody balances; do not manufacture opening
  stock, tool calibration certificates, staff competencies or production figures.

## Full acceptance exercise

1. Register/edit machine and location; verify the machine picker, hierarchy
   and component diagnostic links. Child assets must not become independent
   weekly reporting machines.
2. Request repair as operator, approve as supervisor, convert and plan as
   planner, assign and start as technician. Verify role/plant denials.
3. Request, approve, reserve, pick and issue materials. Consume one of two
   issued units, return the second; reconcile costs and stock.
4. Request, approve and issue a calibrated physical tool. Reject unsafe or
   unavailable tools. Verify tool custody, return and damage/repair handling.
5. Request an additional electrical skill. Reject a mechanical-only assignee;
   assign the eligible electrical technician and record individual labor.
6. Tool transfer: current custodian requests transfer; stores approves; sender
   confirms physical handover; receiver confirms receipt. A single acceptance
   must not move custody. Preserve origin work-order reference, transfer ledger
   and quantity. Receiver returns the tool, stores confirms; completion remains
   blocked until custody is resolved. A transfer does not grant work-order
   execution permissions. The existing transfer is technician custody on the
   originating work order, not an arbitrary cross-order reallocation. For
   pooled tools or a different work order, return to stores and reissue.
7. Record actual breakdown/restoration times, not technician labor time.
   Completed downtime is calculated from the timestamp interval; unplanned
   full outages contribute engineering downtime. Planned/partial events do not
   count as full failures. A repair start/stop alone is not proof of machine
   failure/restoration. Verify open outage completion blocker.
8. Submit completion, supervisor verification, planner closure and locking.
9. In the isolated synthetic example, record AT=1440, ST=480, DT-P=180 and
   three distinct engineering outages of 60 minutes each. Expect DT-E=180,
   NF=3, OT=960, MTBF=320, MTTR=60, availability 84.21%, utilization 66.67%,
   variance zero. Submit as Production Manager; independently approve as
   Plant Manager; verify edits after approval are refused.
10. Reconcile actual weekly/monthly/quarterly/annual analytics and XLSX/
    printable outputs with source records. Generate closed-order PDF,
    work-order, material reconciliation, tool custody, labor, downtime,
    cost, asset history and closure-audit exports.
11. Verify authorized desktop/mobile views, disabled PM routes and correct
    module entitlements. Do not certify a mock-backed report as a real export.
12. Obtain signed customer acceptance and retain evidence of every step.

## Deployment admission

GitHub-first review and full green CI, verified artifact and backup, separate
shared-platform and GTP customer deployment, post-cutover health and role
checks. No artificial acceptance records in the customer's live database.

## Automatic timing and one active job per technician

- Capture actual breakdown time on the registered-machine maintenance request,
  or explicitly confirm that breakdown occurred at submission. Unknown physical
  breakdown time is not replaced by a guessed time. The linked outage follows
  the conversion and lifecycle milestones automatically. Confirm physical
  restoration independently of technical completion and closeout.
- The server preserves the first approval and planner assignment times.
  Use status history and technician timer intervals, not request updatedAt.
  Older approvals without a new immutable milestone may use historical
  status-change comments; missing evidence remains unknown.
- A technician can have multiple assigned/paused jobs but only one live
  execution timer. Start job A; attempt B (reject); pause A; start B;
  attempt to resume A (reject); pause B; resume A. Test concurrent starts
  and different technicians independently. PostgreSQL enforces the rule.
- Compare measured active execution, person-minutes, reported physical
  downtime, resource waits and elapsed turnaround separately. Waiting
  intervals may overlap across a team and must not be added as an exact
  decomposition of machine downtime. A recorded request-to-issue interval
  is not necessarily the period the machine was idle.
- Verify actual lifecycle PDF/Excel exports and timestamps on the customer
  installation after certification. Do not infer production acceptance from
  work order closure or infer physical restoration from timer completion.
