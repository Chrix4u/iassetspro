# Execution backlog

This is the public-safe engineering execution ledger. Do not include customer identities, production records, credentials, infrastructure details, private audit evidence, or confidential acceptance documents. Keep detailed restricted acceptance evidence separately.

## Execution contract
- [ ] Select the highest priority unblocked vertical slice; verify requirements and current source before implementing.
- [ ] Complete database/API/UI/authorization, failure recovery, responsive layout, automated tests and documentation as applicable.
- [ ] Run exact-head required CI; merge only after all gates pass; verify combined main and release artifact deployment separately.
- [ ] Record commit, test run, deployment evidence and next action. A passing page test does not prove workflow acceptance.
- [ ] Use GitHub-built, checksum-verified releases; retain only active runtime and verified rollback on host. Never seed or mutate production for tests.

## P0 — Navigation, commissioning and acceptance
- [x] Original 73-route browser audit (#714).
- [x] Expanded 36-route operational audit (#717).
- [x] Final 17-route standalone audit (#719).
- [x] Three contextual detail routes passed on first contextual audit.
- [x] Final contextual viewer retest and combined 130-route audit (#722); deployed in f938d6c.
- [ ] Review screenshots at desktop/mobile, including intermediate widths and overflow in filter bars, tables, dialogs and navigation.
- [ ] Walk through complete isolated onboarding: organization, plant, departments, functional location hierarchy, equipment position, asset category and registration, assigned users.
- [x] Isolated independent location history and primary relocation/frozen MR/WO snapshots (#732–733); actual browser reports passed in CI 46052647826.
- [x] Isolated factory workbook onboarding, multilevel assemblies/parts, parameters and meters (#731); actual browser test passed in CI 46052647826.
- [ ] Complete interactive commissioning for all input variants, editing, search, opening meter and error recovery.
- [ ] Verify equipment image/nameplate ingestion, AI suggestions, human approval, duplicate prevention and source provenance.
- [ ] Verify licensed real CAD/scan import, model validation, component mapping, zoom/pan/rotate, exploded view and mobile controls. Clearly distinguish illustrative geometry; physical validation requires authorized evidence.
- [x] Installed spare-part plant and provenance integrity (#723): ten regression tests, merged and deployed.
- [x] #753 component registry digital-twin ownership and concurrent duplicate acceptance passed CI 46271751013; combined main CI 46273518798 and deploy 46274544175 succeeded. Historical inconsistencies remain read-only audit work.
- [ ] Independently verify remaining cross-plant asset/component relationships, concurrent duplicate/quantity handling and historical inconsistencies without mutating real records. Added aggregate-only SQL integrity review and isolated schema verification; authorized live read-only execution remains outstanding.

## P0 — Production operations
- [ ] Shift definitions including overnight, crew and team leader, planner targets and published plans.
- [ ] Restrict operator entry to assigned shift/asset and authorized time; validate target inheritance, units, delays, stoppages, defects and meter readings.
- [ ] Verify independent approval, repeat submission/idempotency, meter integration, correction audit and unauthorized role rejection.
- [x] Compare production formula and period aggregation to controlled repository workbook mapping (#739, CI 46136357384); daily, Sunday-start weekly, monthly, quarterly, yearly, custom intervals, mixed units and unreported vs approved-zero shifts passed. Original external workbook and export parity remain separate acceptance tasks.
- [ ] Confirm original owner workbook and exported figures against witnessed input.
- [x] Integrated isolated production meter → PM due → work-order closure → 10,500-yard recurrence regression (#725, CI 46033149251); merged.
- [ ] Complete owner-guided commissioning demonstration from fresh asset registration through production, PM and repairs. Extended isolated same-machine test now covers operator MR, supervisor approval, planner WO, technician usage, store reconciliation, stock balance and final closure; exact-head CI 46273805700 passed all ten gates; #758 merged 94066e49. Combined CI/deploy and physical witness still required.

## P0 — Preventive maintenance
- [ ] Task library, templates, part-specific assignments, calendar and usage frequencies only.
- [ ] Validate zero baselines, meter monotonicity, calendar recurrence, next due, scheduler idempotency and duplicate prevention.
- [x] PM inspection filter layout and synthetic planner-to-A4 portrait worksheet (#736, #738 CI 46136160210); all 44 Repairs UAT cases passed, PDF attached.
- [ ] Verify sight/instrument technique, actual parameter bounds and physical evidence with engineer.
- [x] Existing isolated corrective WO lifecycle coverage (UAT-34, deployed baseline #750); pass after defect does not close corrective work, authorized planner closure advances due, replay does not regenerate.
- [x] #752 UAT-34 early evidence, unavailable measurements and concurrent request-key conflicts passed required CI; deployed via combined CI 46271768847 and deploy 46272964937.
- [ ] Planner scheduling/assignment, supervisor verification, technician evidence, completion and next-due reset only at authorized closure.
- [ ] Confirm PM reports, compliance, overdue, backlog and exports against controlled reference cases.

### Preventive-maintenance Action List parameter assignment — 2026-12-04
- [x] Add a no-write assignment preview with create/reuse/revise/conflict counts, existing reading counts, exact task links and registered component ancestry. Require explicit confirmation before saving; retain existing limits and readings on conflict.
- [x] Validate parent ancestry within the selected machine and block assignment for broken, cyclic, over-depth or cross-machine ancestry. Keep the preview read-only; recheck hierarchy and task ownership on the write API. Bound requests at 500 distinct parts / 1,500 part-checkpoints and allow a 90-second serializable transaction.
- [x] Add API, utility and UI contract regressions. Local evidence: 48/48 tests across seven focused files; ESLint passed; focused TypeScript check passed. No production records were changed.
- [x] Run exact-head GitHub CI: commit `02b6b7482959870b883e7f31bb910bfcd5a0a6fc`, workflow run `47443685044` passed all 11 required jobs (migration preflight, lint, unit tests, Repairs TypeScript gate, production container build, production build, three Playwright shards, Repairs UAT, required CI gate). Repairs UAT passed. Build/release artifacts are retained in GitHub Actions; no production records changed.
- [ ] Complete populated-state visual review at desktop/tablet/mobile widths (automated viewport assertions and screenshots are not a substitute for visual review); obtain engineer-witnessed actual part hierarchy, calibrated limits and readings. Then merge only after required review/protection, verify combined main CI and authorized deployment.

## P0 — Repairs and inventory
- [ ] Request, supervisor decision, planner review, conversion to work order, assignment, team lead and safety instructions.
- [ ] Parts/tools request, approval, reservation, issue, custody and handover; permissions and quantity constraints.
- [ ] Technician execution, start/pause/resume, time logs, readings before/after, attachments, tasks, used/wasted/returned materials.
- [ ] Storekeeper reconciliation, returned tools, damaged tools, transfers, defective components, refurbishment and scrap disposition.
- [ ] Verify stock/cost accounting, transaction rollback, concurrency, audit trace and no double counting.
- [ ] Supervisor verification/rework and planner closure; PDF work order, detailed repair report and historical workbook parity.
- [ ] Full isolated role-based demonstration with real fixture records; no production writes.

## P1 — Supporting modules and platform
- [ ] Asset health, reliability estimates and condition trend semantics; label proxies, validate actual data and calibration.
- [ ] Quality, safety, checklists, training, shift handover and time logs: test CRUD, workflow transitions, permissions and error states.
- [ ] IoT, monitoring, historian, connectivity, observability: test data ingestion, plant scope, empty/error/retry states and actual device integration where authorized.
- [ ] Reports, notifications, chat, settings, licensing and queue management: verify end-to-end functionality and role matrix.
- [ ] Responsive desktop/tablet/mobile UX, accessible dialogs, keyboard navigation, readable labels, loading/error/empty states.
- [ ] Security: API authorization, tenant/plant isolation, input validation, secret hygiene, concurrency, backup restoration and rollback.
- [ ] GitHub CI/CD: build, unit/browser suites, release package, checksums, deploy and health verification. Record any skipped tests and reason.
- [ ] Documentation: keep setup and role procedures accurate; distinguish automated coverage from physical/owner acceptance.
- [ ] Native/mobile/desktop packaging only where separately specified and applicable; do not claim a browser audit verifies native clients.

## Current checkpoint
- Main 794996b8 passed required CI 46082341387 and Deploy 46084158226. Live health verified; earlier combined release 0589776f deployed via 46067118747.
- #731–733 actual isolated browser reports verified multilevel factory onboarding, independent location history and frozen maintenance location snapshots. Deployed CI 46052647826 platform reports: 220 passes, zero failures/flaky, 46 skips. Some older suites catch errors and skip; do not count those as coverage.
- #734 commissioning preflight and #735 private photo provenance/hotspot integrity merged and deployed. CAD storage preflight passes; private synthetic photo/scan acceptance passed. Genuine OEM geometry, actual machine evidence and off-server recovery remain separate gates.
- #736 PM and asset filter corrections merged; both responsive filter scenarios passed, but sticky shortcut scenario passed only on retry in CI 46066271910. This change reserves the shortcut footprint and checks the scroll viewport remains stable across visibility transitions on desktop/mobile. Exact-head CI required before merge.
- #737–739 merged and deployed as 815aacb4; combined CI 46138113796 and Deploy 46139776676 succeeded, live health verified. Main platform actual reports: 220 passes, 47 skips, no unexpected/flaky failures. The individual #738 Repairs UAT report had 44/44 first-pass; #739 period regression passed.
- #740 exact-head CI 46152145969 and combined main CI 46158511714: 267/267 platform + 44/44 Repairs browser tests passed on first attempt, zero skips or failures. A4 PDF attachment verified. Deployed 4dba2cfb via 46159610002; healthy database/cache. Personal preferences and day-first save correction included.
- #741 exact-head CI 46158587781: all ten gates passed; 267/267 platform + 44/44 Repairs first attempt. Fresh-machine commissioning preflight, production-to-PM closure and actual approved/unreported CSV artifacts verified. Merged 3c6d92d0; combined CI 46160141318 and Deploy 46161083981 succeeded.
- #742 private CAD source digest, exact mesh path, independent approval, confidentiality and irreversible withdrawal acceptance: exact-head CI 46160722142 passed 267/267 platform +45/45 Repairs, no skips/retries/failures. Merged dab391a7, main CI 46164669722 and Deploy 46165701355 succeeded; exact live SHA and DB/cache health verified. Synthetic transport evidence only, not actual OEM conversion or certification.
- #743 merged 0bb38479 following successful CI 46176195241; #744 off-host recovery kit merged 3f82fd51 following successful CI 46175841714; combined CI 46178685377 pending. #743 guided machine evidence workspace: public manufacturer/model source-search links, optional photo/2D route, approved scan/OEM routes, plant-scoped human attestations, revision fingerprint, independent reviewer, rejection/revocation/history, links to setup tabs, isolated browser/API and unit acceptance. CI passed. No genuine files or physical sign-offs recorded. See docs/machine-engineering-evidence-review.md.
- New engineering source acquisition: structured Z.ai search with consent and durable quotas; plant-scoped local document matching; authorized exact-host bounded direct public download and protected original upload/checksum retrieval. Live VPS Z.ai endpoint reset twice; explicit fallback retained. CI pending; no provider entitlement or actual supplier licence claimed. See docs/engineering-source-acquisition.md.
- Remaining external acceptance gates: authorized exact installed-machine manufacturer/model/serial and drawing revision, authentic licensed STEP/IGES/BREP or approved original GLB and source licensing, engineer-verified component mapping and real images/measurements, witnessed role-based commissioning, original workbook comparison, authorized off-host backup/restore destination. Never certify physical geometry or provenance using synthetic fixtures. Keep production records and credentials out of this public repository.
- Next: verify #743 exact-head CI and combined deployment. Extend authorized source discovery and evidence review as required after field testing. Conduct owner/engineer witnessed acceptance with real data; do not invent source files or physical sign-offs.

### Industrial AI specialist upgrade — 2026-11-28

- #745 source acquisition passed exact-head CI 46179094196 and merged fad00a90; main CI 46183534079/deployment to verify. Z.ai endpoint live resets remain unresolved.
- Independent capability profiles: native Gemini multimodal/grounded search/image, OpenAI vision/image, native Anthropic text and compatible text adapters; protected original source and advanced illustration workflows; isolated provider credentials; UTC request budgets, explicit paid tests and text-only fallback; legacy remains active until configured. See docs/industrial-ai-specialists.md. Implementation branch feat/industrial-ai-specialist-profiles-20261128; CI pending. No actual new vendor credentials, charges or physical engineering evidence recorded.
- Remaining: provision authorized Google key, run real capability tests and comparative industrial visual benchmark; verify actual image dimensions and component fidelity; confirm supplier entitlements and physical acceptance, authorized off-host backup destination. No claim of verified OEM geometry from AI.

### AI release and owner acceptance checkpoint — 2026-11-28 23:15 UTC

- #745 deployed fad00a90 (main CI 46183534079, deploy 46184499056). #746 deployed 3059424a (main CI 46191695269, deploy 46192631718; 268 platform and 47 Repairs browser tests passed, zero failures/flaky/skips). #747 deployed 20284f29 (main CI 46193209050, deploy 46194194303). Live health HTTP 200 and anonymous credentials route HTTP 401 verified.
- Credential vault provisioning resolved on authorized production VPS: owner-only vault and separate 32-byte master, environment-aware preflight successful, no secrets printed. Read-only metadata at 23:14 UTC: no independent provider credential stored, legacy Z.ai GLM-5.3 retained, no specialist profile saved. Await owner key entry through the application, then account model listing and nonconfidential capability tests. Do not assume listed models have free quota or paid image entitlement.
- Next unblocked: isolated production-build browser acceptance of real credential form, encryption, RBAC, stale writes and catalogue-driven free-tier preset. Synthetic CI-only vault and mock browser catalogue; no external provider call. Branch test/industrial-ai-credential-acceptance-20261128. CI and deployment pending. Physical/OEM evidence and off-host recovery remain distinct external gates.

### Global application dialog modernization — 2026-11-28

- #748 credential acceptance CI 46200792599 passed all ten gates and merged b517678d; main CI 46201679265 pending. User requested all native browser alert/confirm/prompt replaced. Audited application source/public scripts and migrated all discovered executable native calls to shared AppDialogProvider. Added explicit action labels, warning/destructive styling, keyboard focus, safe cancellation and lint guard. Existing browser-owned security/permission prompts cannot be replaced by the app. Updated browser acceptance tests and synthetic prompt/alert coverage. See docs/application-dialogs.md. Final CI, merge and verified deployment pending.


### Provider credential feedback and Gemini discovery diagnostics (2026-11-29)
- [x] Implement explicit save success/error feedback, persisted last-saved timestamp, pending labels and safe Google error classification.
- [x] Add synthetic unit and browser regression cases; no live generation or credential disclosure.
- [x] #750 PR CI 46213702217, main CI 46216599679 and Deploy 46217483118 passed; exact live release 00f47d42 verified.
- [ ] DEFERRED by owner 2026-11-29: Google model discovery still rejects the free-tier project despite identity verification. Preserve credentials and do not enable paid usage. Resume provider troubleshooting separately; not a blocker for core operational UAT.

### Production correction integrity — 2026-11-29
- [x] Align rejected-record correction with locked planner fields; preserve original shift identity and previous review metadata in audit.
- [x] Extend isolated production UAT with reject/resubmit, unauthorized attempts, meter immutability and audit assertions.
- [x] #751 passed CI 46267666398; deployed with #752 via combined CI 46271768847 and deploy 46272964937. Continue core commissioning independently of Gemini.

### Material reconciliation integrity — 2026-11-29
- [x] Reject reconciliation before physical issue; never derive physical custody from approved quantity. Protect finalized consumption and stock from rewrites, permit exact replay only. Validate technician declaration and physical-return condition inside the transaction and persist the matching audit atomically.
- [x] Extend existing isolated procurement/material browser UAT with premature reconciliation, closed-state rewrite and exact replay assertions.
- [x] #754 exact-head CI 46272351742, combined CI 46273518798 and deploy 46274544175 succeeded. No live stock or production records changed.

### Consolidated operational hardening checkpoint — 2026-11-29
- [x] #755 spare-part custody: optimistic state guards, authoritative work-order plant validation, concurrent refurbishment/store-release acceptance. Exact-head CI 46272802723 passed 10/10.
- [x] #756 tool transfer: physical tool and originating work-order plant authority, restricted receipt finalization and regression tests. Exact-head CI 46272927208 passed 10/10.
- [x] #757 PM recurrence: explicit meter identity and historical observations, observed zero baseline, verified completion compliance, 850/1024px responsive checks. Exact-head CI 46273440003 passed 10/10.
- [ ] Consolidate these three reviewed code changes against current main with full fresh required CI; original branches retained until combined merge. Only backlog edits conflict; all twelve non-document files verified unchanged on main since their respective merge bases.
- [x] #758 integrated fresh-machine lifecycle and 13-check aggregate audit passed exact-head CI 46273805700. Isolated fixture only; no authorized live database audit yet. Main 94066e49 CI 46320903721 pending.
- [ ] After combined release: verify active runtime, isolated test artifacts and targeted responsive screenshots. Real OEM source files, original owner workbook, physical witness and authorized off-host recovery remain external acceptance requirements. Gemini stays deferred.

### Final acceptance evidence and administrator audit — 2026-11-29
- [x] #758 main CI 46320903721 and deployment 46321881568 succeeded; live health exact 94066e49 verified.
- [x] #759 consolidated CI 46321119106 passed 10/10 and merged 7b186772; combined main CI 46322268917 pending.
- [x] Reviewed 133 paired desktop/mobile CI captures (266 screenshots) from #758. Broad layout consistent; some captures taken during initial loading and mobile request modal capture not reliable. This is not populated-state or physical-machine signoff.
- [x] Implement audit-log paginated payload rendering, explicit all-plant admin-only aggregate report in a PostgreSQL read-only transaction, and isolated API/UI authorization and responsive evidence. No production query executed. User-authorized administrator must run report in application after deployment; findings require separate review.
- [x] Improve creation-modal evidence and wait for production machine selector before capture. Fresh CI pending.
- [ ] Actual owner workbook PRODUCTION SURVEY 2026.xlsx not recovered from available file sources; original workbook, authentic licensed CAD or approved scan, actual nameplate and independent field witness still required. Do not infer physical or workbook acceptance from synthetic data.

### Name-first intelligent industrial discovery — 2026-11-30
- [x] Owner direction: machine-name-only technical drafting supported; genuine files and physical signoff are optional enrichment for ordinary asset entry, required for corresponding authenticity claims.
- [x] Integrate authorized public name search into draft generation via configured Z.ai structured results, shared quotas, no automatic provider switching, truthful fallback, retained candidates and identity suggestions. Remove fake timed progress and instructions to fabricate manufacturer/model/costs.
- [ ] Exact-head CI, merge, immutable deploy and actual provider smoke test; Z.ai connectivity not verified and Gemini deferred.
- [ ] Separate editable hierarchy preview before import, per-component evidence/variant resolution, authorized document/image acquisition and optional source-backed 2D/3D pipeline. Never label synthetic CAD authentic.
- [ ] Original production workbook supplied in conversation; compare actual formulas privately without publishing customer data.

### Reviewed machine-name onboarding import
- [x] Implement private bounded preview, 30-minute actor/plant/installation binding, single-use transactional import, editable assembly/component/spare names and removal, and PM exclusion after topology changes. Preserve numbered candidate source links, not verification claims.
- [ ] Exact-head CI, browser acceptance, deployment and live provider verification.

### Source and visual continuity
- [x] Preserve true assembly/component registry parent relationships and proposed spare codes, so visual drill-down follows the reviewed tree. Keep stock candidates inactive and do not invent installed parts.
- [x] Preserve original returned research references after registration; support public-name source refresh, authorized image retrieval from allowlisted hosts, decoded PNG/JPEG/WebP intake, protected previews and model-level reference retention before nameplate confirmation.
- [x] Add engineering-source workspace directly in Visual Explorer and one-click retained GLB selection for existing private CAD review; real STEP/IGES/BREP conversion still requires the protected offline engineering handoff. No image or geometry is promoted automatically to installed-machine evidence.
- [ ] Combined CI and live provider acceptance; advanced source-backed geometry still depends on authentic authorized original geometry.

### Interactive reference visualization and source-backed part mapping
- [x] Add registered-hierarchy 3D navigation, orbit/zoom, branch focus and exploded schematic spacing tied to real registry IDs; never claim model geometry is authentic. Source-specific protected image hotspots allow component drill-down with plant-scoped reference-only audits.
- [x] Persist original numbered candidate evidence separately from fresh search results and show per-component links in Visual Explorer. Authentic GLB files enter existing protected CAD mapping/approval; raw CAD conversion remains offline.
- [ ] Combined CI, full isolated browser acceptance and deployment. Live Z.ai search, model-specific genuine CAD retrieval and physical match remain external verification items.

- Name-first commissioning release: updated legacy one-click contract checks for reviewed preview/import, added isolated database-backed one-time import and source-retention acceptance, and removed legacy paid/overwriting 3D-generation entry point from onboarding. Use Visual Explorer for hierarchy 3D and authorized CAD. CI must pass before merge/deployment; synthetic fixtures do not validate live vendor access.

### Combined onboarding acceptance correction (2026-11-30)
- Run 46333873548: seven jobs passed; two browser suites failed (database acquisitionCondition rejected unknown; mobile explorer expected the old seven-tab count). Do not deploy this head.
- Add non-data-changing acquisition-condition migration permitting explicit unknown for AI drafts; normal manual creation remains New/Used; existing unknown can be retained or resolved on edit. Expand mobile test for eight required modes and optional engineering-source access, three-row layout and actual hierarchy selection/focus. Full CI and deployment evidence pending.

### Follow-up: legacy 3D publication isolation and reference image acceptance
- [x] Retire the three unused automatic 3D publication/status APIs only after the reviewed explorer migration. Keep URL contracts with authenticated 410 response and migration guidance; do not call external providers or overwrite any existing model. Existing models, stored files, credential configuration and protected CAD/illustration workflows are untouched. Future optional mesh generation must use a separately reviewed candidate-only pipeline.
- [x] Extend isolated original-source UAT with decoded PNG retention, model-reference scope, exact bytes and digest, valid part marker, denied invalid/foreign/unauthorized mapping, retrieval and clearing. Add API regression for retired 3D endpoints.
- [ ] Retarget after #762 merges and run full CI; do not deploy independently before explorer replacement.

### Verified onboarding merge — 2026-11-30
- [x] #762 corrected acquisition-condition migration and eight/nine-mode mobile acceptance passed all ten gates in 46336904275; merged 5afa17d0. Main CI 46340261246 pending. Main tree exactly equals the tested branch tree f73373bf.
- [ ] Rebase the seven-file #763 follow-up on the squash merge by preserving its tree, not by replaying older commits. Fresh combined CI required. Existing source files and all earlier release evidence retained.

### Engineering proposal review completeness
- [x] Allow explicit candidate manufacturer/model corrections and addition of missing assemblies, components and spare proposals before import. Bound counts and reject invalid positive source indexes under new parents. Revised identity/parent/component clears stale technical specifications, source links, and PM suggestions instead of reusing old engineering claims. Keep new additions marked reviewer proposals, not verified OEM facts.
- [ ] Exact-head CI and visual/browser acceptance. Live Z.ai unauthenticated TLS probes 2026-11-30 02:22 UTC failed for both search and chat, no credentials/billing requests sent. Do not disable TLS verification or enable a paid fallback.

### Gemini-first onboarding integration — 2026-11-30
- [x] #762 main CI 46340261246 and deployment 46341447166 passed; verified live 5afa17d0 and healthy database/cache. #764 exact-head CI 46340633289 passed all ten checks and merged a1d31cb2; combined main CI 46361123159 pending.
- [x] Connect the name-first search path to configured native Gemini grounded research, respecting Google terms: return grounded result and required suggestions to the requesting review screen only; never store, mine, or reprocess it into draft or acquisition records. Separate normal Gemini intelligence generates editable unverified drafts with actor-attributed budget and no automatic retry/failover for explicitly configured specialists. Retain existing optional Z.ai path.
- [x] Improve sanitized Google provider rejection diagnostics, including explicit location eligibility failures. Unauthenticated VPS Gemini HTTPS probe returned 403 with valid TLS on 2026-11-30; this proves transport only, not credential acceptance. Earlier authenticated discovery FAILED_PRECONDITION remains unresolved; use existing settings model-discovery test, never expose/decrypt key outside app, no paid requests or region bypass.
- [ ] Exact-head CI and deploy; verify authenticated Gemini model listing and capability access with authorized owner account. Free-tier preset does not enable grounded research or images automatically; owner must approve any potentially billable capability.

### Gemini current-model selection and eligibility — 2026-11-30
- [x] #764 main CI 46361123159 and deployment 46362243101 passed; live a1d31cb2 healthy. #765 exact-head CI 46361669955 passed 10/10 and merged ae8f94b7; main CI 46366927074 pending.
- [x] Google documentation checked 2026-11-30: https://aistudio.google.com/docs/deprecations and https://aistudio.google.com/docs/pricing. Gemini 2.5 Flash alias redirects from Dec 1, 2026; prefer listed 3.5 Flash-Lite then 3.1 Flash-Lite, retain 2.5 Flash-Lite only as listed fallback. Never infer free-tier entitlement from arbitrary model names. Keep search/images/fallback disabled for free-tier staging. Add explicit inaccessible-model/project-free-tier failure guidance and no change to saved profiles or credentials.
- [ ] Exact-head CI and deployment. Authenticated Google project eligibility remains to be verified by the authorized owner via AI Configuration; Ghana is a supported region but no inference entitlement follows from region listing. No billing or key replacement.

### Consolidated readiness follow-up — 2026-11-30
- [x] #759 consolidated production, PM and custody CI/deployment; #762 reviewed onboarding main CI 46340261246/deploy 46341447166; #764 protected reference and hierarchy editing CI 46361123159/deploy 46362243101; #765 Gemini CI 46366927074/deploy 46368245519; #766 latest model-selector main CI 46375406404/deploy 46376795449. Live release 6546826d healthy DB/cache verified 10:20 UTC. Superseded PRs #755–757, #761, #763 closed, branches retained.
- [x] Latest exact-head #766 run 46367258668: 3773 unit tests, 276 platform browser tests, 47 Repairs acceptance tests; inspected AI Configuration 1440/390 screenshots and live authentication boundaries. Owner confirmed model discovery from local computer, but same application provider request rejected location; hosting support contacted. No billing, region workaround, credential changes or confidential provider data. Gemini is external-blocked and not a core UAT prerequisite.
- [x] Fix React hierarchy index allocation purity and add database-backed reviewed assembly/component/spare import acceptance. Protect engineering image markers with optimistic revision checks under existing per-source lock; stale writes get 409 and require reload. Increase research UI timeout for native Gemini adapter. Prevent stale spare return stock credit by binding authorized revision/quantity/identity and committing authoritative custody audit atomically; map validation failures to HTTP 400. Add regression tests.
- [ ] Exact-head CI, merge and immutable deploy. Continue independent fixture-based operational checks. Actual OEM sources, original production workbook, owner-witnessed physical and authorized live audit/restore remain external; do not mark as witnessed. 

- [x] AI generator sends selected form plant for preview and commit rather than stale global header; labels accessible, small-screen selectors stacked, no customer-identifier prompt example. Extend isolated browser fixture with visible reviewer edits, mobile overflow check, error display and actual atomic import of captured selection; provider output simulated only in test.

- [x] Responsive dialog switches mount boundaries at 768px: lift reviewer selection to the stable generator parent and allocate manual IDs deterministically from existing selections. Protect against a stale response after closing/reopening the generator and accidental rapid duplicate submission. The mobile review test explicitly crosses the breakpoint with edited items and must preserve them.

### Verified custody and reviewer release — 2026-11-30
- [x] #767 exact-head ae549e01 CI 46400593249 passed 10/10 (3775 unit, 276 platform browser, 47 Repairs UAT). Squash merged 7cad8e4d; identical tree 1a8f11ba. Main CI 46438204687 pending, deploy separately verify.
- [x] Authorized owner independently tested same key from VPS: IPv4 model listing returned 200, IPv6 returned 400 FAILED_PRECONDITION location. Default Node fetch selected IPv6 in an unauthenticated transport probe. Hosting support investigating; no IPs, keys, network changes, forced route, or paid fallback in source. App still reports location rejection after reported host correction. Await confirmed eligibility, not an operational module dependency.
- [x] Remove unverified blanket preset and implicit Z.ai fallback: advanced staging requires discovered account-listed known candidate IDs and explicit potentially billable feature confirmation; no image route when no supported candidate is listed. Free-tier preset remains preferred, disables research/images/fallback. Explicit Gemini provider selection no longer auto-fills guessed models. Keep manual candidate entry separate from model discovery and provider inference entitlement. Improve location diagnostics even for upstream 403. Extend unit and browser regression.
- [ ] Combined exact-head CI, merge, deployment; no external inference or paid request made. Continue independently with owner acceptance and real engineering evidence when supplied.

- [x] Distinguish uncommissioned component defaults from health assessments in the machine details, visual explorer, maintenance picker and plant-authorized health API. Preserve legitimate stored zero and all existing rows. The existing operational weighted score is explicitly a historical heuristic (asset-level IoT alerts and absence of observations do not prove condition). Add isolated API/unit tests; no claim of calibrated prediction or physical acceptance.

### Owner acceptance preparation — 2026-11-30
- [x] #767 combined main CI 46438204687 and deploy 46440355265 succeeded; live 7cad8e4d healthy 16:34 UTC. #768 exact-head 448ca4a0 CI 46439268239 passed 10/10 (3782 unit, 276 browser, 47 Repairs UAT). Merged cd07117b; main tree 5c0d3f0b equals tested branch; combined CI 46463643526 pending.
- [x] Isolate engineering source workspace by machine ID; reset authorization when revision or retention statement changes, clear selected file after success, and extend isolated browser UAT for actual protected image placement, stale revision rejection and reload. Refresh source acquisition instructions to reflect Gemini/Z.ai, image limits, and reference-only mapping. CI and deployment pending; physical match remains independently witnessed.

### IPv4 preference and verified acceptance merge — 2026-11-30
- [x] #768 main CI 46463643526 and deployment 46465761665 succeeded; live cd07117b healthy verified 23:27 UTC. #769 exact head e0be6c80 passed all 10 required checks and merged 5f652915; combined main CI/deployment still required.
- [x] Owner authenticated retest confirmed same physical VPS IPv4 returns model catalogue HTTP 200 while IPv6 receives HTTP 400 FAILED_PRECONDITION location. Hosting provider recommends Node's ordinary ipv4first preference. Independent unauthenticated probe with NODE_OPTIONS=--dns-result-order=ipv4first selected IPv4. Implement the preference solely in production iAssetsPro Node bootstrap before queue registration and canary early return. No change to system DNS/network, TLS verification, proxy, credentials, billing, provider-specific denial handling, or actual hosting region; IPv6 remains available. Unit regression covers normal/canary/Edge/development runtime behavior.
- [ ] Exact-head and combined CI, deploy, verify startup DNS preference and authorized owner model discovery; model listing is not inference entitlement. Continue upstream IPv6 geolocation correction independently.
- [ ] Separate scheduled Code Quality run 46519554154 failed Prisma schema format check; deployable release CI passed. Correct formatting through GitHub-first tooling, not production database or runtime edits; verify actual scheduled quality gate separately.

### Issued-custody accounting hardening — 2026-11-30
- [x] #769 main CI 46537030447 and deploy 46538673834 succeeded; exact live 5f652915 healthy 23:48 UTC. #770 exact-head CI 46537231920 passed 10/10 (3783 unit, 276 browser, 47 Repairs UAT), merged cc84c237; combined main CI 46539932232 queued. Authenticated owner model discovery still pending deployment.
- [x] Linked spare custody must use actual positive issued quantity, never approved quantity; bind material identity and issued quantity/revision during atomic accounting. Reject unrelated stock identities, cross-plant material/installed inventory and stale removal changes. Add isolated regression tests. No data backfill or production stock mutation. Legacy issued records with zero actual issued quantity require authorized reconciliation rather than fabricated credit.
- [ ] Exact-head CI, merge and verified deployment. Scheduled Prisma formatting check and owner acceptance remain outstanding.

- [x] #770 combined CI 46539932232 and deploy 46541493724 succeeded; live cc84c237 healthy 2026-12-01 00:07 UTC. Production startup log confirms ipv4first; authenticated admin model discovery/inference remains unverified. #771 run 46540151495 passed lint/type and 3786/3787 unit tests, failing only a source-contract assertion expecting the old weaker removal guard. Update assertion to require all strengthened guard fields; rerun full gates before release.

### AI machine result dialog visual correction — 2026-12-01
- [x] #771 corrected exact-head d28869a3 passed all ten gates and merged f9ee697d; combined main CI 46553987594 running. Owner confirmed authenticated Gemini model listing and reported actual generated asset result screenshot with horizontally clipped title/identity and overlapping buttons.
- [x] Remove nested Radix result ScrollArea and nested review scroll; use a single bounded responsive dialog body and separate non-overlapping action footer. Widen dialog within viewport, wrap long names/codes/identity strings, use bounded grids and dynamic viewport heights; prevent closing during import. Add isolated browser result assertions at 390, 809, 1366 and 360 widths, using synthetic long strings and actual isolated import response. CI/deployment still pending. Free-tier research disabled remains deliberate; unverified results are not OEM data.

- [x] #771 combined CI 46553987594 and deployment 46555550650 passed; live f9ee697d healthy at 05:20 UTC. #772 initial CI 46554172351 passed lint/types, 3786/3787 unit tests; static sizing contract still expected old vh and mobile auto minimum. Update contract for dynamic viewport bounds, both shrinkable scroll bodies and separated footer; rerun all release gates.

### Visual Parts Explorer workspace — 2026-12-01
- [x] #772 exact head 5e457591 passed all ten checks; merged 31fac44f, combined CI 46590826460 running.
- [x] Implement container-aware drawing/hierarchy/details workspace, explicit minimum canvas height 380px, drawing-only expansion and branch-focused schematic with coded direct children, six per page. Add viewport and drill-down regressions. This remains a schematic, not physical geometry. No production data changes or paid AI requests. CI pending.
- [ ] Continue visual enrichment with reviewed machine/assembly/part illustrations, coded mapped hotspots and genuine CAD where available; confirm image generation entitlement separately.

- [x] #772 main CI 46590826460 and deploy 46592447231 succeeded; live 31fac44f healthy 07:34 UTC. #773 initial CI 46591399373 passed lint/types and 3785/3787 units; two static contracts expected obsolete fixed heights. Updated contracts to assert container-aware pane bounds and minimum canvas height. Full CI required.

### Coded illustration navigation — 2026-12-01
- [x] Extend protected specialist illustration annotations with exact machine/direct-child IDs, normalized positions, unique child mappings, write membership and optimistic conflict checks. Overlay actual internal codes; saved annotation is explicitly not installed geometry. Preserve source and per-image scope. Clear/reload annotations; navigate into the child's illustration or coded schematic. Include bounded child names/types in authorized illustration prompt, no internal codes in added prompt data. Legacy image action now explicitly confirms external data/possible charges. Added API and UI regression coverage. Pending CI and deployment after layout release.
- [ ] Verify actual licensed image model and account quota using authorized owner test; obtain real machine photos/CAD and witness physical mapping before certification. Do not automatically request paid image generation or generate misleading OEM geometry.

- [x] #774 isolated Repairs UAT added for authenticated protected synthetic image retrieval, browser marker placement, stale save rejection, machine → assembly → terminal part navigation and details. No external inference or actual geometry claim. Exact-head checks pending.

### No-provider schematic 3D navigation — 2026-12-01
- [x] Add generic mechanical/electrical 3D symbols for registered part names (bearings, fans, motors, rollers, heaters, cabinets and others); unknowns remain neutral blocks. Coded assembly view pages direct children, selecting a code or shape drills to that exact registered branch, up/root navigation remains available, and leaf records are retained. This requires no AI image entitlement and is explicitly not OEM CAD or safe disassembly geometry. Unit tests cover symbol and identity/page selection. CI pending.

### Combined visual release and optional vision assistance — 2026-12-01
- [x] #773 corrected head 5c3d1e82 passed all ten gates (46599622330) and merged 5f26ffb6, exact tree identical; combined main CI 46601288802 running. #774 initial run 46600604805 passed lint/types and 3794/3795 units; only obsolete unguarded update source assertion failed, corrected. Combined #775 carries #774 implementation and tests plus 3D symbols; reconciled with identical #773 main tree. Merge combined release only after current exact-head CI. Preserve #774 history until combined release is verified.
- [x] Add optional authorized AI vision suggestions for protected generated illustrations. Verify original bytes, scope plant write access, downsample without crop, supply bounded direct child names with local indexes, reject invalid/duplicate/foreign output, preserve existing marker positions and require manual review/save. No automatic provider request, no physical certification, no fallback vendor or production test. Unit parser and synthetic-response browser acceptance added.
- [ ] Verify exact-head release CI and production deployment; test live image entitlement and real illustrative output only with authorized owner configuration. Actual manufacturer geometry and witnessed acceptance remain external.

### Visual release deployment and image readiness — 2026-12-01
- [x] #773 merged 5f26ffb6, main CI 46601288802 and deploy 46603042368 succeeded; exact live build healthy at 08:18 UTC. Combined #775 head 39f64389 passed all 10 checks (3815 unit, 276 platform browser, 48 Repairs UAT), squash merged ac2e6063; main CI 46605772592 running. Exact tree a38e1b54 matches tested PR. #774 is included; keep until combined release verified.
- [x] Expose plant-authorized local image/vision readiness without contacting providers, explicitly distinguish disabled/legacy/missing credential/configured from entitlement, hide legacy button when specialist profile disables it, select configured image profile and supported adapter resolution/reference options, default 1K; no setting or billing changes. Add unit coverage. CI pending.

- [x] Bind authorized illustration generation to the exact displayed provider and model; stale or absent selection receives 409 before inference. Isolated UAT checks local readiness response shape, denied anonymous/foreign access, stale provider rejection and actual browser status. No real external call or credential disclosure.

### Reviewed existing-machine hierarchy regeneration — 2026-12-01
- [x] #775 main CI 46605772592 and immutable deploy 46607490209 succeeded; live ac2e6063 healthy 11:35 UTC. #776 exact-head 8c6416b1 passed ten gates (3820 unit, 275 platform browser, 48 Repairs UAT), merged 9552bed7; combined main CI 46637911602 pending.
- [x] Owner asked whether an existing AI machine can be regenerated. New-machine importer creates separate records; never use it to overwrite an existing machine. Add explicit additive hierarchy refinement under existing hierarchy workspace. Only public/authorized names/types sent with local references after consent; native intelligence quota, no fallback. Validate bounded ordered additions and existing sibling duplicates, generate internal codes server-side, preview ownership/expiry/revision, review selected parent closure, serializable atomic creation and audit, uncommissioned status. No overwrite/deletion, asset relocation, OEM certification, stock/PM/BOM mutations. Existing records and relationships preserved. Tests pending.

- [x] Add isolated browser/API UAT using stored synthetic preview, explicit consent and reviewed selection. Actual commit tests retained identity, new uncommissioned parent/child, stale and duplicate rejection; no provider calls. CI pending.

### Combined release and transfer integrity — 2026-12-01
- [x] #777–780 merged; combined main CI 46651370486 and deploy 46653732354 succeeded. #774 closed as superseded.
- [x] Replace legacy transfer debit/fictitious receipt with audited whole-stock relocation, plant scope, separate approval, active same-plant location associations, current quantity validation, atomic lifecycle, and replay guards. Reject direct stock movement transfer type. CI pending.
- [ ] Explicit plant-owned inventory locations and per-location stock ledger, including all receipt/issue/return/adjustment/reservation/transfer paths, migration reconciliation, concurrent accounting and independent storekeeper acceptance. Partial and cross-plant transfers remain blocked. No production data mutation.

### Explicit inventory location ownership — 2026-12-01
- [x] #781 exact-head CI 46690383950 passed all ten gates; merged fd62ac28. Combined main CI 46698074490 pending verification.
- [x] Add nullable plant ownership to legacy inventory locations without assuming or backfilling physical ownership. New locations require an active owning plant; legacy ownership confirmation checks existing assignments and history, writes an audit, and rejects reassignment. Scope locations and counters; validate registered initial item location without changing existing stock. Relocation requires explicit same-plant ownership and allows a verified empty destination. Isolated acceptance added; CI and migration verification pending.
- [ ] Per-location quantity ledger, reservation/accounting reconciliation, partial and inter-plant transfers, all stock mutation paths and independent physical acceptance remain separate work. See docs/inventory-request-integrity.md. No automatic changes to existing production balances or legacy location ownership.

### Physical inventory count integrity — 2026-12-01
- [x] #782 exact-head checks passed; merged ad55ffe8 with identical tested tree. Main CI 46706929211 pending, production fd62ac28 verified healthy; two retained releases and 80% VPS utilization.
- [x] Correct adjustment approval trusting client direction, including UI sending gain for every approval. Require explicit current and counted quantities, enforce type direction, snapshot current balance/location/revision, plant scope and approval permission, conditional stock/status writes, movement and audit in one serializable transaction. Legacy pending adjustments without count evidence may be rejected and resubmitted only; no automatic historical balance changes. Isolated concurrency, stale-count and cross-plant regression added. CI and deployment pending.
- [ ] Reconcile prior adjustments with authorized physical counts and review other stock mutations before implementing per-location ledger. Do not infer historic stock differences or alter live quantities automatically.

- [x] #782 combined CI 46706929211 and deployment 46709600602 passed; live ad55ffe8 healthy 20:06 UTC, 63 GB available and exactly two retained releases. #783 initial exact-head CI: lint/types passed, 3824/3825 unit tests passed; obsolete static permission assertion and Prisma formatting check failed (schema validated and client generated). Align formatter and contract to actual stronger approval authority; do not deploy until all gates pass.

- [x] #783 exact-head CI 46734536753 and quality run 46734536831 passed; merged 9c6a8495, identical tested tree. Combined main CI and production deployment pending. #784 exact-head CI 46734351713 passed independently; reconcile with #783 and retest combined tree before merge. Production read-only audit found 37 items, 22 without location, 2 unowned locations, no historical adjustments and no mixed-plant or unassigned requests.

### Location book-balance journal foundation — 2026-12-01
- [x] #783 main CI 46738259352, deploy 46740851209 passed; live 9c6a8495 healthy. #784 combined CI 46738361428 passed, merged 52edf865 with identical tested tree; final main CI 46751895346 pending at start of this task.
- [x] Trace stock writes across inventory, repairs custody, purchasing, receiving, commissioning, AI asset creation and imports. Add transactional book balance change capture with unverified opening snapshot, plant-scoped paginated location view and isolated regression test. See docs/inventory-location-book-journal.md. No live quantity correction, no physical count claim, no split-stock enablement.
- [ ] Exact-head CI and production verification. Implement allocation/reservation accounting and migration of all stock writers before enabling partial/interplant transfers; physical reconciliation and acceptance outstanding.

### General requisition reservation and custody — 2026-12-01
- [x] #784 final main CI 46751895346 and deploy 46754061628 passed; live 52edf865 healthy. #785 exact head quality passed, required release gate running.
- [x] Add explicit reserve, partial/full handover and unused reservation release with authoritative location/unit, separate permissions, stale-version guard, atomic stock movements and audit. Match existing Repairs available-stock semantics; do not double debit at issue. Guard absolute counts and location/unit/active-status changes while reservations outstanding; show available/reserved quantities in location journal. Isolated acceptance added. See docs/inventory-request-custody.md.
- [ ] CI and deploy; validate all existing repair and procurement interactions, independently reconcile physical stock; implement authoritative split-location allocations, partial/interplant transfers and location-specific returns. No production balance changes by this work.

### Opening allocation projection and readiness — 2026-12-01
- [x] #785 and #786 both passed 13 checks; #786 includes complete #785 changes and was merged as 616e327c with exact tested tree f7568b2e. #785 closed as redundant, not lost. Final main CI 46761756150 pending.
- [x] Add transactionally synchronized single-location allocation projection, explicit unassigned bucket, reject independent ordinary writes and stale projection, plant-scoped readiness queue and ledger validation. No historical quantity correction or physical verification; see docs/inventory-allocation-readiness.md. Isolated acceptance added.
- [ ] CI and release verification; implement authoritative split allocation mutation contract and migrate all custody/receipt/issue/return/count paths before enabling partial/interplant transfers. Independent physical reconciliation remains required.

### Location-bound stock writer contract — 2026-12-01
- [x] Combined #785/#786 main CI 46761756150 and deploy 46763730994 passed; live 616e327c healthy. #787 passed all 13 checks and merged f5f79f84, exact tree a62d9889; main CI 46769011527 running.
- [x] Convert all seven existing available-stock update paths to shared plant/location/unit/revision claim. Add non-inferred movement location metadata, reject invalid opening quantity, prevent stale same-quantity relocation races; isolated regression and unit checks. See docs/inventory-location-writer-contract.md.
- [ ] CI and release verification. Explicit bucket selection, multi-location persistence/custody migration, partial/interplant transfers and physical acceptance remain open.

- [x] #787 main CI 46769011527 and deploy 46771379989 passed; production f5f79f84 verified healthy. #788 initial CI 46769432866 reported 11 failed unit tests: old fixture lacks active and location/unit/revision fields and static assertions expect replaced inline claims. Update fixtures and assertions to validate the stronger exact snapshot contract without relaxing stock guards. Correct error wording for inactive/invalid balances; retest all gates.

### Same-plant allocated partial transfers — 2026-12-02
- [x] #788 corrected exact-head 190dfd38 passed all 13 checks (46773269153/46773269212); merged 95152d06, main CI 46830049799 pending. #787 live; read-only audit 37 items and journal entries, 22 unassigned, zero projection mismatches.
- [x] Add explicit allocated transfer mode, source-specific quantity, atomic source/destination bucket accounting and journal without changing aggregate, approved transfer write hold, scoped balance/ready views, source selection and mobile actions. Legacy whole-stock clients preserved. Existing operations remain bound to primary; aggregate count adjustments require consolidation. New isolated acceptance added. See docs/inventory-allocated-transfers.md.
- [ ] Exact-head CI and deployment, independently witnessed physical reconciliation. Location-specific direct receipt/issue/return/repair reservation and count selection beyond primary, interplant accounting remain separate gates.

### Explicit location receipts, issues, counts and general custody — 2026-12-02
- [x] Add location movement trigger and exact before/after bucket evidence; item aggregate updated atomically with journal. Explicit source/destination for manual receipt/issue; location-specific count submission and stale-safe approval; general requisition reserve/release uses selected original location, issuance no double debit. UI selectors and scoped per-location reservation display. Legacy primary operations retained.
- [ ] CI/deploy, verify split workflow and physical acceptance. Explicit repair material reservation/return and procurement receiving location selection, interplant item identity/cost accounting, zero bucket cleanup remain separate requirements.

### Repair and procurement location custody — 2026-12-02
- [x] Explicit storekeeper source on repair reservation; preserve unit and source through issuance/serviceable return/reconciliation, damaged return holds inherit location, accepted spare returns can select actual destination. Purchase receipt and quality release choose same-plant usable storage; quarantine remains outside available stock. Scoped storage-option endpoint and UI dialogs; legacy unassigned workflows retained. No historical inferred custody.
- [ ] CI and physical acceptance; validate alternate UI entry points and interplant quantity/valuation conservation. See docs/inventory-repair-procurement-location.md.

- [x] #788 main CI 46830049799 and deployment 46831674413 passed. #789 CI 46830772982 reached database migration and failed SQL delimiter (42601) in replacement journal function; all builds/unit passed. Correct delimiter on combined #791 branch, add early isolated migration and trigger smoke gate before builds; production unchanged by failed candidate.

### Inter-plant equal-cost transfer workflow — 2026-12-02
- [x] #791 migration preflight succeeded (46833113068), one outdated gate contract failed while 3827 unit tests passed. Fixed assertion in 08b5a340; retest pending.
- [x] Add explicit inter-plant transfer request, equivalence evidence, equal-cost/unit/category validation, dual plant write authority, approval hold, physical receipt/cancel confirmation, atomic paired stock movements and two plant audit records; UI panel and unit policy tests. No historical stock mutation or invented part mapping. See docs/inventory-interplant-transfer.md.
- [ ] Combined CI and deploy; integrated browser/storekeeper UAT; finance-approved cost-difference method, general ledger integration (if required), separate dispatch/in-transit stock, cross-plant permission review, and physical reconciliation. Do not claim those are implemented.

- [x] Add isolated integrated API/database acceptance for same-cost cross-plant posting, explicit scope rejection, unequal-cost refusal, approved hold, receipt confirmation, replay, cancellation and both audit records. Full CI still required.

### Empty allocation retirement and readiness accuracy — 2026-12-02
- [x] Combined #792 live (main CI 46839517129, deploy 46841541183), 37 items, no allocation or quantity mismatches. Correct primary ownership readiness classification; count all storage allocations in location list, not just primary associations. Add explicit empty secondary allocation retirement with immutable command, atomic journal and audit, serializable transaction, and guards against outstanding general/repair/quality/transfer/count custody. Protect location deactivation against open interplant and quality custody; add ledger action and isolated regression. No production stock mutation.
- [ ] CI and deployment, real physical acceptance, finance policy and OEM evidence remain outstanding.

### Explicit inter-plant dispatch and transit custody — 2026-12-02
- [x] #794 quality, unit, migration and build gates passed; browser acceptance running at start. Add confirmed physical dispatch (source debit), durable in-transit stock/value, receipt (destination credit), return cancellation (source credit), deferred matching movement validation, conservative custody holds and scoped shipment/value overview. Extend empty allocation retirement/location deactivation/same-plant overlap guards to transit. Previous completed records unchanged, approved records require physical dispatch confirmation. Integrated UAT verifies debit, no premature receipt, replay and returned shipment; CI pending.
- [ ] Full CI and deployment; actual physical shipment acceptance, partial receipt/discrepancy disposition, approved unequal-cost/cross-currency/general ledger policy remain separate. No inferred production dispatch or stock changes.

### Partial shipment custody and discrepancy reconciliation — 2026-12-02
- [x] #795 main CI 46860350469 and deploy 46862375378 passed, exact live e2be53c4 verified 10:53 UTC; both migrations and four new triggers enabled. 37 inventory items and zero allocation mismatches, 22 unassigned, no interplant records. Two retained releases.
- [x] Implement versioned partial receipt/physical return, per-event quantity/value conservation and revision/replay protection, immutable discrepancy reports and approval-authorized physical recovery, available-stock exclusion, scoped paginated custody history and outstanding value, database linked movement checks, isolated regression. No loss write-off or invented historical evidence. CI and deployment pending.
- [ ] Validate combined release; approved damaged/lost stock disposition and valuation/general ledger policy, independent physical reconciliation, genuine CAD evidence remain required. Single discrepancy category per shipment at a time; remaining good material can be posted while reported quantity is held.

### Documented permanent shipment-loss disposition — 2026-12-02
- [x] #796 corrected candidate passed 12/14 checks, Repairs UAT and consolidated gate pending. Implement separate loss request with quantity/value at current custody revision, immutable two-person approval/rejection, administrator review and external finance authorization reference, exact linked no-stock writeoff event and loss value from original transit book value. No automatic approval or GL posting. CI pending.
- [ ] Finance must provide actual authorized external accounting reference and applicable ledger policy; no direct general-ledger or unequal-cost posting enabled. Physical acceptance and authentic OEM evidence remain external gates.

- [x] #796 exact-head CI 46867841086 / 46867841022 and main CI 46870588989 / deployment 46872829793 succeeded. Production fb4355b0 healthy 11:39 UTC; partial-transit migration completed, 37 items, zero allocation mismatches, 22 unassigned, no transit events or shipments. #797 exact-head CI 46870573252 / 46870573241 passed all 14 gates, including independent reviewer writeoff acceptance. Main squash changed ancestry; reconcile combined source tree using main as parent and rerun CI without bypass. No production stock changes.

### Finance review and evidence export — 2026-12-02
- [x] #797 previous exact candidate passed all 14 gates; reconciled main ancestry at 6f33e4d3, fresh CI required. Add read-only unequal-cost comparison (recorded source/destination costs and variance; no policy selected) and scoped per-shipment machine-readable subledger evidence including dispatch, receipt, return and approved loss with external reference. Validate evidence conservation, reject unsupported legacy history, no currency inference, no GL posting. Add UI actions and isolated tests.
- [ ] CI, merge and deployment. Unequal-cost posting and general-ledger account mapping remain gated by actual finance-approved cost method, currency/entity policy and accounting-system requirements. Do not treat exported evidence as posted journals. Physical stock location review and authentic OEM acceptance remain external.

### Maintenance target policy — 2026-12-02
- [x] User clarified repair requests and repair WOs target the asset, PM WOs target actual coded parts. Production read-only baseline: 3206 MRs (37 unregistered), breakdown 563 and corrective 2592 WOs, 261 preventive WOs; 12 active PM schedules have non-part targets (1 assembly, 8 components, 3 instruments), 8 active part schedules. Preserve historical component links as repair diagnostics; no guessed retargeting or production data edits. Enforce registered part on new PM schedules, direct assignments, manual PM creation, same-part bundle generation and scheduled/meter/legacy signal engines; asset context and part ownership validated. Prevent PM conversion from repair requests and generic type/target changes. UI exact part selector and explicit legacy target warning. Candidate CI pending.
- [ ] Resolve legacy non-part PM schedules/assignments with engineer-verified part IDs and resubmitted recurrence/inspection tasks. Prevent new invalid-target generation; existing historical records retained. Test updated fixtures and deploy only after full CI; physical acceptance remains external.

- [x] Additional production review: 44 active direct PM assignments, 33 part-level and 11 non-part; only 32/261 historical preventive work orders have exactly one currently valid part link. Add plant-scoped paginated legacy target review and explicit hold visibility in PM Schedules, enforce matching scheduled task targets, add isolated request/WO/PM API regression. No automatic historical data edits. Tests pending.

- [x] Target-policy continuation: update legacy regression fixtures without disabling recurrence checks; strict part-level visual picker; add projected maintenance target to list/detail/technician/print views with unavailable-technical-module handling; mobile inspection repair requires the source asset; legacy review now offers create replacement (engineer chooses registered part, tasks and recurrence) and explicit confirmed retirement using existing audited deactivation. Neither operation changes historical records automatically. Candidate CI required; physical mapping remains engineer-owned.

- [x] Read-only production review: 48 open preventive WOs lack exactly one currently valid part link (19 draft, 9 requested, 6 waiting shutdown, 14 in progress). Block first execution of invalid PM target through canonical readiness and transition guard, but preserve already-started execution/rework and historical closure. Treat uncommissioned AI draft parts as ineligible until engineering commissioning; current production's 233 coded parts comprise 232 operational and one decommissioned. No existing record was altered. CI pending.

- [x] Correct #799 failed gate: PostgreSQL JSON-array containment for critical findings and typed inspection-template JSON; align direct assignment lock contract with replacement-asset protection. Owner-authorized GitHub commits 1063f437 and ad3cfbfd. No quality-gate bypass or production mutation.
- [ ] Verify corrected exact-head CI, integrated Repairs/PM UAT and deployment; review historical nonconforming targets without automatic retargeting.

- [x] #798 exact candidate a79983b5 passed all 11 reported checks and merged 6a2bfe43; main CI 46993511889 running. #799 passed 9/11 checks including Repairs UAT, TypeScript and unit tests; browser work-order title assertion captured the new asset subtitle. Corrected test to assert exact actual title and navigation, retaining strict assertions (558402e3). Combined candidate must pass all gates before merge.

### Legacy work-order exception review — 2026-12-03
- [x] #799 exact-head and combined main CI passed all 11 gates; deployment 46998706579 succeeded. Active release 275a83f4 healthy; both protected endpoints reject anonymous access. Repairs UAT 63 scenarios passed. Two production releases retained.
- [x] Add read-only, paginated open PM work-order exceptions with plant and explicit work-order view-all/management scope, missing/multiple/invalid target reasons, start-block versus already-started execution distinction, and direct work-order navigation. Preserve all historical records; no auto-cancellation or reassignment. Isolated acceptance added; CI pending.
- [ ] Obtain engineer-confirmed mappings and carry out authorized replacement/retirement and physical inventory/OEM acceptance. Unequal-cost finance policy remains an external decision. Do not infer physical evidence.

### Commissioning readiness alignment — 2026-12-03
- [x] #800 candidate 82195181 passed all 11 CI gates; merged 4551e14c, identical tree. Main CI 47003657110 pending. Reconciled historical PR file hashes without closing non-identical drafts.
- [x] Align machine commissioning PM check with the deployed strict part-target policy; reject missing, wrong-asset, non-part, uncommissioned/decommissioned and mismatched schedule targets from ready counts. Report held active task/schedule records and unsupported recurrence separately. Add route and evaluator regressions. No production mutation or physical certification.
- [ ] Complete candidate CI and release verification, witnessed engineering and inventory evidence.

### Plant-scoped asset setup review — 2026-12-03
- [x] Commissioning PM correction #801 passed all 11 gates and merged at 78817e8c; final main CI 47007179498 running.
- [x] Add paginated configuration-gap review to asset register, with recorded nameplate, operational part and optional private model filters; scope all counts and rows by authorized plants, no physical certification or data mutation. Isolated acceptance added; CI pending.
- [ ] Witness actual asset data and verify release. Do not publish production asset records in public GitHub.

### Verified release checkpoint — 2026-12-03
- [x] #800 main CI 47003657110 and deployment 47005548671 succeeded. #801 main CI 47007179498 and deployment 47009090406 succeeded. #802 exact-head CI 47008179040, main CI 47013664445 and deployment 47015296369 succeeded. Production 32b00c34 healthy, setup-review endpoint rejects anonymous requests; two production releases retained. Earlier pending release checks for these changes are superseded by this checkpoint.
- [x] Removed only verified obsolete dependency trees and four linked worktrees whose history and local changes were recoverable from main. Remaining local workspaces must preserve unique branches, staged changes, ignored development notes and private configuration. No production records modified.
- [ ] Next engineering UAT: select authorized plant, open Asset Register > Asset setup review, verify actual nameplate and full functional location, register and commission coded part hierarchy against engineering evidence, verify 2D/3D source and markers, configure calendar or meter recurrence on actual parts, independently witness a preventive work order and an asset-level repair from request through closure and custody reconciliation. Capture actual operator evidence privately; do not mark physical acceptance based on synthetic CI fixtures. CAD is an optional visualization route, not a prerequisite for routine maintenance.
- [ ] Finance/storekeeper: confirm real storage ownership and opening balances; resolve unassigned stock using physical counts; exercise issue, return, transfer, reconciliation and approved discrepancy disposition. External finance-approved unequal-cost and ledger policies remain required.

### Primary functional location review — 2026-12-03
- [x] #803 checkpoint main CI 47026029247 and deployment 47027463923 succeeded; live 17447082 healthy. Add plant-scoped primary functional location gap filter to the Asset Setup Review. Count only current active primary assignments with matching plant/system and an active assignable level. Never infer locations from legacy free text. Add isolated acceptance; no production mutation.
- [ ] Candidate CI and deployment, actual location/path validation by authorized engineers.

### Final PM review privacy correction — 2026-12-03
- [x] #804 main CI 47077848160 and deploy 47080263725 passed; live b8e1c92e. Redact foreign-asset component metadata from historical invalid-target review rows while preserving the actionable mismatch reason. Add isolated UAT regression. No production data changes. GitHub-hosted CI remains authoritative.
- [ ] Verify candidate and deployment. Physical engineering and inventory acceptance remain separate.
- [x] #805 second CI 47101328750: PM privacy acceptance passed; unrelated damaged-tool UI test matched duplicate headings and retries exposed legacy tool-code allocation collision. Scope heading to main content and allocate numeric TL sequence under transaction-scoped advisory lock with atomic audit. Add second creation assertion; fresh CI required.

- [x] CI 47104344062 caught malformed allocator edit (replacement-string expansion of SQL regex dollar anchor). Reconstruct transaction block and align unit-test mock for transaction/query; preserve audit and browser coverage. Fresh CI required.

### Backlog closure and material reporting — 2026-12-03
- [x] #805 exact-head CI 47111011244 passed all 11 checks and 64/64 Repairs UAT. Squash merged f12d10be; combined main CI 47116269728 still requires final deploy verification.
- [x] Executed the repository's 13-check operational-integrity SQL using an authorized live read-only transaction. Results retained in restricted operator context; no production identifiers or findings published. Any historical exceptions require authorized reconciliation; do not rewrite closed custody.
- [x] Reconcile prior historical checkpoint entries against verified GitHub deployment history: #759 46323291094, #775 46607490209, #776 46639720879, #777–780 46653732354, #781 46700741174, subsequent inventory and transfer releases 46709600602, 46740851209, 46754061628, 46763730994, 46771379989, 46831674413, 46841541183, 46862375378, 46872829793, 46885743188, 46995423290, and #799–804 46998706579, 47005548671, 47009090406, 47015296369, 47027463923, 47080263725 all succeeded. Historical pending deployment notes are superseded where these release records establish completion; independent operational/physical acceptance remains open.
- [x] Correct material reconciliation report to use actual issued and recorded returned quantities, outstanding custody, exact per-row return value, unit-separated quantities, plant-authoritative report scope, explicit historical integrity exclusions and stable snapshot pagination. Never label custody returns realized savings or usable stock. Add direct calculation tests and isolated picked/issued/closed API acceptance. No production changes.
- [ ] Exact-head CI and release verification for reporting correction; authorized historical custody reconciliation, actual engineering and financial signoff, broader supporting-module TypeScript debt, scheduled quality check and verified off-host recovery remain outstanding.

### Verified operational closeout and legacy PM review — 2026-12-03
- [x] #805 main CI 47116269728 and deploy 47118700197 succeeded; production verified healthy. #806 exact-head CI 47117932906 passed all 11 gates, 64/64 Repairs UAT; merged fbb06f2f; main CI 47132758147 pending at checkpoint.
- [x] Scheduled Code Quality manual run 47132889402 passed all three jobs, including Prisma validation/format. Dependency security audit is advisory, not proof of absence of vulnerabilities.
- [x] Retired three independently verified inactive linked historical worktrees after preserving ignored evidence privately and confirming current source against GitHub main. Shared repositories and active/rollback releases retained. Remaining unique/dirty work requires review, not destructive cleanup.
- [x] Align legacy PM review with commissioning readiness: report mismatched/inactive parent schedules, unsupported header recurrence and effective task recurrence; add scoped exact asset review; use direct assignment basis versus legacy linked task maintenance mode as the current due engine does. Preserve existing historical condition-trigger behavior separately; no new frequency choice, automatic retargeting, or production data mutation. Extend isolated tests.
- [ ] Verify candidate exact-head CI and deployment. Continue outstanding operational coverage and supporting module debt; physical, finance, authorized off-host recovery remain evidence-dependent.

### Supporting module closeout — 2026-12-03
- [x] #806 main CI 47132758147 and deployment 47135022702 succeeded, including 64/64 Repairs UAT.
- [x] #807 exact-head CI 47134407022 and main CI 47137278099 passed; deployment 47139544026 succeeded. Live release e0bc665e verified healthy and two production releases retained.
- [x] #808 exact-head CI 47135952422 passed all 11 checks, merged 7253e406. Main CI 47164088431 pending at checkpoint. Compiler diagnostics decreased from 273 to 238 with zero touched-file diagnostics. Telemetry, graph, failure history, backlog and cross-domain access correction; physical prediction and KPI calibration remain unverified.
- [ ] #809 recovery boundary: first CI caught a multipart fixture environment failure, corrected using native Node web APIs. Candidate validation pending. No actual recovery executed, operator backups unchanged.
- [x] Correct BOM relation projections, historian JSON persistence and unconfirmed/confirmed result typing, avoid caching nonexistent downsampling checkpoints. Prevent new retention templates from creating overlapping broad deletion rules: single inactive draft with longest aggregate horizon. Reject obsolete generated tier policies and invalid durations before deletion. Add synthetic regressions. No production cleanup executed.
- [ ] Candidate CI and deployment, remaining TypeScript and supporting-module functional verification, owner-approved retention migration, physical and financial acceptance, independent recovery evidence, and unique-workspace reconciliation remain open.

### Permanent storage retention — 2026-12-03
- [x] Audit project roots and deployment policy; identify absent durable releases and unexpected obsolete SQLite in historical CI runtime. Do not publish those historical artifacts or retire local recovery copies without verified safe replacements. Combined #809–810 main CI 47167150246 and deployment 47169616007 passed.
- [x] Add VPS_STORAGE_POLICY.md, GitHub permanent artifact publication/readback, packaging privacy gate, root-only lock-coordinated retention with known-good marker and archive/content/reference verification. Add synthetic policy tests; preserve existing monitor/timer and protected records.
- [x] Validate and merge the retention implementation; exact-head main CI 47384478920 passed all required jobs, including unit tests, lint, build, production container build, three Playwright E2E shards, Repairs/RWOP UAT, and the required CI gate.
- [x] Backfill the current and previous production runtime artifacts from CI runs 47167150246 and 47164088431. Independently re-download the original CI artifacts and permanent GitHub assets; verify SHA-256 manifests, provenance/sanitization reports, and member-level archive equality (23,816 and 23,811 members). Both permanent releases are published and non-draft.
- [x] Install the reviewed root-owned deploy core matching merged main source; wrapper and core SHA-256 attestation now match the repository's deployment workflow.
- [x] Verify production health, PostgreSQL/Redis, active release identity, and two retained release directories. Remove only temporary validation copies created during this audit.
- [x] Production deployment switch was explicitly re-enabled after recovery and installed deployer attestation checks on 2026-12-05. Main releases e5352cd4 and 441f23d0 subsequently deployed through the normal GitHub workflow.
- [ ] Verify the post-deploy known-good marker, two-release retention result, restricted cleanup report, local/public health, PostgreSQL/Redis, PM2 workers, timers, authentication and private media after the authorized deployment.
- [x] Complete an isolated full PostgreSQL restore drill: create a fresh private dump of `lightworld_iassetspro_db`, verify its SHA-256 and archive listing, restore the complete custom-format dump into a newly initialized temporary PostgreSQL 18 cluster on a private Unix socket, and verify 212 restored relations. Stop and remove the isolated cluster after success; retain the root-only dump and checksum under `/var/backups/lightworld/iassetspro-postgresql/`.
- [x] Run the private CAD Restic backup service successfully (20 snapshots) and perform a full repository read-back: 20/20 snapshots and 19/19 packfiles, `no errors were found`. CAD backup source/repository/password remain root-only; this is still a same-host encrypted backup.
- [ ] Complete an independent off-host PostgreSQL plus private-CAD restore drill. `/etc/lightworld/offsite-restic.env` and `/etc/lightworld/offsite-recovery-key-escrow-confirmed` are absent, and no rclone remote is configured. An authorized owner must provision an independent remote Restic target and confirm recovery-key escrow outside this VPS before off-site sync/restore can be certified.
- [x] Audit custom-role permission recovery for #656 using isolated restores of 10-Nov and 14-Nov pre-deploy backups plus read-only live counts. The four extra roles (`planner`, `requester`, `storekeeper`, `team_leader`) have zero mappings in both backups and live DB; no authoritative lost grants evidenced, no permissions changed, no speculative restoration. Record findings on issue #656; keep open for assigned-user/function-access review.
- [ ] Review remaining divergent/dirty worktrees and old temporary development directories individually; no force-removal or broad recursive deletion.


### iAssetsPro PM inspection assignment — exact-head CI checkpoint (2026-12-04)
- [x] Correct Playwright responsive test serialization: return plain numeric dialog dimensions instead of a DOM element.
- [x] Exact-head commit `02b6b7482959870b883e7f31bb910bfcd5a0a6fc`; CI run `47443685044` passed all 11 required jobs, including Repairs UAT and production build. Artifact SHA-256 manifests are available from GitHub Actions; release artifact is CI output only and has not been deployed.
- [ ] Review populated-state screenshots at 390/768/1440 widths; current CI screenshot set includes route-level desktop/mobile captures, while the PM assignment responsive assertions verify viewport bounds.
- [ ] Engineer-witness actual registered part hierarchy, calibrated limits and inspection readings; do not infer physical acceptance from synthetic fixtures.
- [ ] PR #821 remains OPEN, merge state CLEAN, no review decision recorded. After acceptance/review, merge through normal protections, verify combined main CI, then deploy only through authorized release workflow and verify live SHA/health.

- [x] Previous documentation-only head `57fecafaa319cd3fc75623a55cf05192862baec3` also passed 11/11 CI jobs in run `47446850796`. Live service healthy, older release still active; explicit production deployment switch remains disabled.
- [ ] Extend the isolated populated assignment browser case with screenshots at 390/768/1440 and explicit one-request confirmation payload/result verification. New CI required; visually inspect resulting screenshots and retain engineering acceptance separately.

### PM preview visual and release follow-up — 2026-12-05
- [x] Exact-head `d63c3f46f10cdca0b09dc94c998f9fd9d991a15f` CI `47541919732` passed all 11 jobs. Retrieved and reviewed actual populated 390/768/1440 screenshots from Repairs UAT. The 390px PM Guide overlaid the modal footer; wider views used an unnecessarily narrow edit/preview layout.
- [x] Move the floating PM Guide below modal overlays, widen the dialog, separate edit from confirmation, show the exact proposed limits/task/interval/state, disable confirmation for blocked hierarchies or wholly conflicting rows, accurately label skipped conflicts and retain conflict feedback after reload. Fix complete ancestry issue metadata; reject non-part, uncommissioned and decommissioned checkpoint targets using existing PM target policy. New local focused validation: 58/58 tests in eight files, source lint and diff checks passed.
- [ ] Verify new exact-head CI, screenshots and normal merge/deployment gates; actual engineering evidence remains separate.
- [x] Recheck recovery prerequisites: retention PR #814 merged; both active and previous GitHub runtime releases published, two production runtime directories retained, live database/cache healthy. Previous independent artifact verification is recorded in the permanent retention checkpoint.

### Combined document and AI maintenance integrity — 2026-12-05
- [x] PM assignment #821 exact-head CI 47545530381 passed all 11 jobs and populated 390/768/1440 screenshot review passed; merged e5352cd4 with an identical candidate tree. Main CI 47548092042 and deployment still require verification.
- [x] Preserve independently passing #811 document/P&ID scope and evidence improvements (CI 47168493741) and #812 AI maintenance context/advisory plant isolation (CI 47168515839). Verified all non-ledger files unchanged on main since their original base; combine patches on e5352cd4 without replacing newer backlog history. Document/P&ID lookup and linking use actual schema, plant authorization and verified evidence boundaries; AI context and advisory scheduling use authorized work orders, same-plant assets and actual recorded skills. No production records changed or physical/AI accuracy certification implied.
- [ ] Run combined exact-head CI, merge after current release verification, and verify the resulting main deployment. Retain both earlier branches until combined implementation is verified. Genuine OCR/CAD/physical evidence and external backup destination remain separate acceptance requirements.

### Verified production and retention follow-up — 2026-12-05
- [x] PR #821 main CI 47548092042 and deployment 47549092469 passed; live PM correction verified at e5352cd4. PR #822 candidate CI 47548427806, main CI 47549825047 and deployment 47550874795 passed. Live 441f23d0 verified healthy with database/cache; superseded PRs #811/#812/#820 closed without deleting branches.
- [x] Diagnose retention holds on two inactive releases: permanent recovery artifacts independently downloaded and verified, no active dependencies, zero modified packaged files, one missing obsolete Playwright report per release, recognized host-generated files, distinct private configuration, and group-write permissions. No production data modified.
- [x] Correct CI archive modes and deployment umask; add explicit no-delete preparation and exact private recovery supplements, bounded recognized drift and content re-verification. Local storage policy suite 23/23 passed.
- [ ] Verify current candidate CI, reviewed privileged deployer installation and production deployment; confirm final two-release retention and private recovery archive readback.
- [ ] Physical acceptance, 21 legacy invalid PM targets, one material-plant mismatch, and independent off-host recovery remain evidence/owner-gated; do not infer or rewrite historical records.

### Final retention verification — 2026-12-05
- [x] #823 exact-head CI 47556894056, main CI 47558256206 and deployment 47559544430 passed; 3888 unit and 340 browser tests passed. Live b38f0ef5 healthy; old releases 7253e406 and ad30e4ac retired after private recovery preservation (1.10 GiB).
- [x] Post-cutover comparison of e5352cd4 found no modified or missing archive files; one additional verifier Python bytecode file prevented automatic retirement. Narrow recognition of that exact generated file retains it in the private supplement, and disable future verifier bytecode writes. All unrelated local content checks remain strict.
- [ ] Verify the candidate and final two-release retention. One old inbox artifact remains protected until independent durable recovery evidence is available.

### Integrated and visual acceptance — 2026-12-05
- [x] #825 exact-head CI 47576062109 passed all 11 gates, 64 repairs UAT. Integrated UAT-34 now registers a fresh machine, exact hierarchy, real running/standstill checklist, alarm, corrective order, material custody and verified closure in isolated CI. Main CI 47578445542 passed.
- [ ] Review rendered screenshot evidence (268 screenshots, 133 distinct subjects; reviewed subset identified truncated repair labels, tall inventory cards, overlapping native date captions). Fix these UI defects and extend broad route audits to 768px tablet. Require targeted DOM geometry regressions plus full CI. No physical certification or production data changes.
- [ ] Real specialist image generation and physical OEM accuracy remain separate acceptance gates; configuration-only checks cannot prove entitlement.

### Dynamic module-specific installation — 2026-12-06
- [x] Prior fixed-ceiling candidate #827 exact head 226ebac passed CI 47649076398; not merged. Engineer clarified normal installation must be governed by existing Module Licensing and Activation, not a separate fixed profile.
- [x] Implement dynamic entitlement authority, audit, revocation, truthful settings state and authenticated registry refresh. Extend shared PM/predictive and other known API guards, asset projections, relevant tabs, PM queue scheduler/worker. Preserve independent company DBs and vendor validity. 61 focused tests passed.
- [ ] Full revised candidate CI and dedicated dynamic module-toggle browser acceptance; remaining cross-domain projection/alias/worker audit and vendor issuance role/provisioning. No production entitlement changes.

### Standalone Repairs gate — 2026-12-06
- [x] Correct the outdated UAT fixture source assertion to verify the full-versus-standalone allowlist and dedicated-database guard; 66/66 focused navigation and module policy tests passed.
- [x] Wire the standalone manual-machine acceptance into mandatory Repairs UAT with its own database, Redis logical database and first-attempt browser result. Document optional Assets/Inventory/Tools and manual machine-name limitations.
- [ ] Exact-head full CI, normal merge, deployed canary, and independent engineer pilot acceptance remain required. No production entitlements or records changed.

### Exact-head pilot acceptance and full-suite fixture repair — 2026-12-06
- [x] CI 47656866166 (c86515b5) passed the dedicated fixed-profile Repairs pilot and the independent dynamic Standalone Repairs lifecycle, including license/activation transitions. Lint, Repairs TypeScript, unit tests, migration, production build/container and three platform browser shards also passed.
- [x] The full Repairs suite reported 57 passes, seven failures and two intentional profile-only skips. All seven failures traced to the missing Digital Twin entitlement in the full UAT fixture (six hidden Visual Explorer tabs and one 403). Add explicit fixture entitlement without changing production licensing; assert Digital Twin remains unavailable in standalone acceptance.
- [ ] Verify corrected exact-head CI, merge and deployment. Physical acceptance, central vendor administration and off-host recovery remain separate requirements.

### Module-specific deployment and vendor operator foundation — 2026-12-06
- [x] PR #827 exact-head and main CI both passed 11/11. Main commit 5101e296 deployed via 47662924541; HTTPS, database and Redis health verified. PR #828 passed all 11 checks and merged as 086d89c0; combined main release remains subject to its deployment gate.
- [x] Implement root-owned, explicit-company vendor entitlement preview/apply foundation with separate vendor authority, reviewed state digest, transactional audit, and no implicit company activation. Focused plan and mocked transaction regressions passed.
- [ ] Disposable PostgreSQL vendor grant/revoke/renew rehearsal, vendor identity provisioning, centralized company registry and authenticated vendor portal, production pilot canary and physical PM acceptance. No live entitlement mutation performed.

- [x] Add the required vendor transaction rehearsal to the isolated standalone PostgreSQL CI job. Verifies renewal preserves activation, revocation clears it, regrant remains inactive, preview does not write, wrong identity/stale digest refuse, and audit entries are persisted. Exact-head CI result pending.

### Vendor customer inventory — 2026-12-06
- [x] PR #829 exact head passed all 11 checks, including isolated PostgreSQL licensing acceptance; merged as 6bcedad4.
- [x] Implement private root-owned customer registry and read-only company/module inspection foundation with explicit installation profile, strict target matching and conservative review flags. Eight focused tests passed.
- [ ] Execute registry inspection against isolated PostgreSQL in required CI; integrate independent vendor web authentication, registry persistence, approval workflows and company provisioning. No live company registration or license writes performed.

### Private vendor operator console — 2026-12-06
- [x] PR #829 deployed as 6bcedad4; main CI 11/11 and deployment 47669371243 succeeded. PR #830 and #831 independently passed 11/11 and merged as 19415e19 and c8e9b497; combined main CI pending.
- [x] Implement separate read-only vendor browser console with loopback-only server, non-root account, authentication, strict host checks, per-company module view, escaped content and no mutation routes. Fourteen focused HTTP/registry/inspection tests passed.
- [ ] Provision dedicated operator service, private registry and read-only roles; execute witnessed browser canary. Individual vendor identities, approvals, enrollment and license mutation UI are not complete.

### Upgrade-safe module licensing — 2026-12-06
- [x] Found deployment reference refresh overwrote vendor authorization and company activation. Corrected metadata refresh to preserve existing entitlement fields; new optional catalog entries start unlicensed. Clean bootstrap checks emptiness before writes.
- [x] 49 focused contract regressions passed. Added actual reference refresh and fresh-install PostgreSQL gates in isolated CI.
- [x] Cancelled main CI 47670185749 to prevent older refresh code deploying; current production remains healthy at 6bcedad4.
- [ ] Verify exact-head CI and corrected deployment, reconcile historical license state against approved contract, and certify actual customer pilot. No direct production license edits performed.

### Vendor audit identity commissioning — 2026-12-06
- [x] Upgrade-safe entitlement PR #833 passed 11/11 including actual PostgreSQL reference-refresh and fresh-install checks, merged as 8ee5de8d. Main CI pending.
- [x] Reconciled private console candidate #832 with upgrade-safe main and preserved both backlog sections; new exact-head CI pending.
- [x] Implement non-interactive vendor audit identity provisioning with target/company validation, first-admin prerequisite, reviewed digest, no account conversion, and transactional attribution. Block login, session creation, customer reset/deactivation/update and directory access. 14 focused tests passed. Extend isolated PostgreSQL acceptance to provision the identity using the actual service rather than a direct synthetic vendor insert.
- [ ] Exact-head full CI, deploy and separate vendor identity/console commissioning. No production identity or entitlement writes performed.

- [x] Add exact fresh-company commissioning acceptance on a separate migrated CI database: first-admin creates once, company profile setup, unauthorized company grant refused, vendor grant stays inactive, company licensing and activation separate, standalone Repairs routes available while other module APIs return 403. Execution pending.

### Scoped vendor console access — 2026-12-06
- [x] Replace shared console credential with individual operator credential digests and explicit per-customer scope. Fail closed on unknown credentials, denied direct access, duplicate credentials and invalid operator configuration. Audit authenticated list/inspection activity with no secret values.
- [ ] Exact-head CI and private deployment; durable audit-log retention, approval workflow and actual customer commissioning remain outstanding.

### Combined vendor release evidence — 2026-12-06
- [x] Production upgrade 47674207167 succeeded at 8ee5de8d. Read-only fingerprint of all 36 entitlement records is identical before/after deployment.
- [x] #834, #835 and #832 each passed all 11 checks; #834 merged as fa2ca581. Integrate identity and scoped console into a single combined candidate; preserve all documentation and require new full CI.
- [x] Implement independent signed license approval handoff with scoped requester and approver public keys, target/environment binding, expiry, exact reviewed digest and transactional approval attribution; no private keys or live changes. Focused tests and exact-head combined CI required.
- [x] Fresh company commissioning #834 deployed as fa2ca581 (47677232115). Combined vendor identity and scoped console #835 merged as a193e81f after 11/11 CI. #836 signed approvals passed independently; merged-main reconciliation and isolated PostgreSQL signed replay test added, CI pending.
- [x] Implement scoped browser license request preparation (unsigned draft download only), strict trusted identity binding, origin and field validation; no database mutation. Eighteen console/registry/inspection tests pass. Full browser approval, durable request queue, actual provisioning and operator commissioning remain incomplete.
- [x] #838 (browser license request and signed approval integration) and #837 (guarded database initialization) each passed 11/11 and merged as 67c88a20 and f94e396b; combined main gate pending. #835 deployed as a193e81f via 47678867179. Signed approval stale replay rejection and transactional audit attribution passed isolated PostgreSQL CI.
- [x] Persistent unsigned request receipt register with private atomic storage, idempotency, requester and explicitly scoped reviewer access, safe downloads, fail-closed validation and tests. Actual operator commissioning and receipt backup remain pending. This is not browser approval execution or infrastructure allocation.
- [x] Implement receipt-bound version 2 approval and transactional completion records with repeat-execution refusal. Seventeen focused tests pass. Real PostgreSQL receipt-bound acceptance remains outstanding; previous version 1 signed replay acceptance passed. Full CI and private operator commissioning still required.
- [x] #840 includes #839; exact CI 47692102563 passed 11/11 and merged as 65eb8cc9. Prior combined production release f94e396b deployed successfully (47692429862).
- [x] Implement read-only execution-status lookup for scoped request receipts; validate exact installation and completion attribution, distinguish absent/conflicting/unavailable evidence, never infer current activation. Sixteen focused tests passed. Full CI and real database/console commissioning remain outstanding.
- [x] #841 execution tracking passed 11/11 (47710810380), merged as 6a73119c. #840 deployed and healthy (47711977411).
- [x] Require explicit endpoint inventory and verify actual database role permissions in each console inspection. Add no-listener commissioning check, connection override and TLS validation, and privileged CI owner refusal rehearsal. Twenty focused tests passed; positive least-privilege role acceptance and real operator setup outstanding. No live credentials or grants created.
- [x] #841 deployed successfully as 6a73119c (47714804976). Introduce three narrow security-barrier inspection views, deny direct base-table reads, and require scoped projection access. Twenty-two focused tests passed; positive rollback-only non-login reader rehearsal added to isolated PostgreSQL CI. No production grants or real console credentials created. Full migration/CI and actual commissioning remain pending.
- [x] #842 exact head passed 11/11 (47713763036). Keep it as the predecessor of the narrower projection candidate rather than installing direct-table inspection grants. Integrated saved-receipt approval, fresh reapproval denial and completion projection assertions in the same isolated CI fixture; actual PostgreSQL result pending.
- [x] #843 exact CI 47715376767 passed all 11 checks, including actual saved-receipt execution/replay denial and restricted projection reader acceptance in PostgreSQL. Merged as 2bd05c1e; main gate 47720380276 pending.
- [x] Add actual private console subprocess acceptance with a dedicated disposable CI login, private operator files, no owner DSN inheritance, loopback HTTP checks, stored completion and fresh unsigned request. Connect guarded bootstrap to fresh-company browser acceptance using a separately owned non-privileged CI database. Seventeen focused regression tests passed. Both new integrated rehearsals await hosted CI; no live operator account or grants created.
- [x] Prepare private console systemd service contract with separate runtime, mandatory preflight, disabled automatic environment loading, restricted filesystem, dedicated account and bounded resource/restart policy. Three contract tests and VPS systemd unit verification passed. Actual service installation and enrollment remain blocked on the authorized runtime/registry and operator credentials; no live unit enabled.

- [x] #844 exact corrected CI 47723170716 passed 11/11; actual private console and dedicated empty database bootstrap acceptance confirmed in logs, zero touched-file TypeScript diagnostics (179 pre-existing repository-wide). Merged as bda4ff58.
- [x] Build standalone vendor-console runtime from reviewed dependency graph, bundle service entry point, include only required external Prisma client/runtime, exclude configuration, publish separate checksummed CI artifact. Local package import smoke check passed (~119 MiB). Actual packaged service CI acceptance and host commissioning remain pending.

- [x] #845 exact candidate CI 47727416326 passed 11/11 including actual packaged console and fresh bootstrap. Merged as 3ef39521; main CI 47731246302 pending. #844 production bda4ff58 passed deployment 47729003144. Host account creation refused by authorized VPS connector; no bypass attempted. Handover consolidates verified pilot workflow and explicit commissioning owners; actual customer enrollment, infrastructure and physical UAT remain open.
- [x] Final runtime main CI 47731246302 and deployment 47732617616 succeeded at 3ef39521; main handover #846 merged as 9851acd5 after 11/11 exact CI. Verified certified console archive SHA/checksum, permissions, and exclusion of live configuration; all 36 existing entitlements preserved. Closed superseded #832, #836, #839 and #842 after comparing successor file trees. Actual operator enrollment and independent customer commissioning remain outstanding.
- [x] Correct industrial connectivity facade type references, persisted telemetry mapping filter and OPC-UA asynchronous/logging contracts. Fifty-two focused regressions passed, including production refusal of unwired providers. No actual device connection, new industrial provider or production telemetry mutation. Full required CI pending.
- [x] #847 industrial connectivity correction passed all 11 required CI checks (47735530838), zero touched-file diagnostics, reducing repository TypeScript diagnostics from 179 to 167. Merged f03a3754; combined rollout pending.
- [x] Correct maintenance-assistant failure history to actual detection-date and failure-mode fields; bounded reliability sample, explicit severity order and no invalid completed-work average. Mobile voice history now intersects server-derived plant scope, work-order assignment permissions and active module entitlements for dispatched history/search/safety queries. Six focused regressions passed. Broader AI context authorization, telemetry overlay, unconfigured providers and physical acceptance remain separate work; no production writes or provider calls.
- [x] Harden direct troubleshooting API context: bounded typed inputs, active Assets module, server-derived plant and role filters, work-order assignment and PM/predictive entitlement checks, consistent asset/order linkage, no unrestricted predictive-history lookup or unchecked citations. Five new route/service tests plus six maintenance-history tests pass. Generic rules remain advisory, not validated diagnoses. Full CI required.
- [x] #847 deployed f03a3754 via 47742168921. #848 and #849 each passed 11/11 (47741642422, 47741334308), zero touched-file diagnostics, merged as 71e76fbd and 7d3c1dac. Combined CI 47746221820 remains the rollout gate. Telemetry overlay now resolves active unambiguous plant-local tags and observed threshold evidence; actual equipment validation remains separate.
- [x] Replace fabricated observability zeroes with measured host load and process CPU seconds; mark uninstrumented counters unavailable, reject nonfinite metric samples and retain measured zero. Dashboard API responses are noncacheable. Thirty-one focused regressions passed after correcting the OS measurement test fixture. No host monitoring changes or production writes. Full CI pending.
- [x] Combined AI and telemetry main CI 47746221820 passed and production deployment 47747775870 succeeded at 7d3c1dac. Monitoring #850 passed 11/11 (47746406293), zero touched-file diagnostics, repository total 158, merged as e0816466. Combined main release gate 47775787593 pending.
- [x] Replace fabricated field route distances, times and savings with straight-line estimates from registered coordinates, preserve genuine zero coordinates, enforce plant/assignment/module authorization and bounded queries, return unavailable counts when unauthorized, and refuse unconfigured location storage without logging precise technician coordinates. Eleven focused tests and lint passed. Actual plant path geometry, consented location storage and physical travel verification remain outstanding. No production records or tracking settings changed. Full CI required.
- [x] Monitoring release e0816466 deployed via 47777786479; field #851 exact CI 47776222363 passed 11/11, repository diagnostics 157, zero touched-file diagnostics. Merged a0a44d39; combined rollout 47778272070 pending.
- [x] PM analytics includes direct part-level assignment bundles with persisted task-cycle provenance, counts each work order once, preserves planned-window versus part-cycle semantics, validates completion timestamps, marks unavailable averages, uses UTC month cohorts and checks active PM and analytics modules. Four focused tests and lint passed. Extended isolated frontend commissioning UAT to create an actual direct bundle and assert reporting inclusion; hosted acceptance pending. Legacy header counts are explicitly labeled, not presented as direct assignment counts. No production data changes.
- [x] Field intelligence a0a44d39 deployed (47780193717). #852 exact CI 47778524640 passed all 11 gates; Repairs UAT summary 64 passed, 3 skipped. Merged 556d7138; combined CI 47785137244 pending.
- [x] Enforce PM reporting role permissions, active PM and Assets modules, and strict plant scope for machine roll-up and compliance reports. Direct assignment compliance queries require preventive WO ownership matching asset and plant; portfolio rejects mismatched asset links. Private no-store responses and generic internal errors. 38 focused tests and lint passed; full hosted CI and physical acceptance outstanding. No production writes.
- [x] PM analytics 556d7138 deployed via 47787255171. PM compliance #853 exact CI 47785517781 passed 11/11, merged b163a024; combined CI 47787845997 pending. Previous UAT report: 64 passes, zero failures/flakes, three dedicated-fixture skips; direct bundle scenario passed.
- [x] Forward-plan integrity: require PM planning permission and active PM/Assets modules; reject invalid part/task ownership as legacy review, require observed active meter with exact asset, component, name and unit; do not treat unobserved default zero or future timestamp as measurement. Match open preventive WO asset/plant and nonempty current cycle key. 22 focused tests passed. No production writes; actual staff capacity and physical measurements still require validation. Full CI pending.
- [x] PM reporting b163a024 deployed via 47789889359. Forward-plan #854 passed 11/11 (47788170802), merged 38970942; combined CI 47858725065 pending.
- [x] Align actual PM meter due evaluation and closure recurrence with part ownership, finite observed timestamps and nonnegative counters; refuse mismatched part meters, future readings and thresholds that cannot advance representably. Preserve observed zero, legacy meter-name compatibility and calendar/event recurrence semantics. 65 focused regressions passed. No production writes; full CI and physical engineering acceptance remain outstanding.
- [x] Forward plan 38970942 deployed via 47861403000. Meter recurrence #855 passed 11/11 and merged 59d91d1b; combined CI 47863561987 pending.
- [x] Offline receipt-bound review preparation: validates exact registered target, original receipt manifest, preview module changes, recomputed preview digest and bounded validity, produces canonical unsigned v2 payload and signing fingerprint. Thirteen focused tests passed including independent ephemeral Ed25519 signatures and tamper rejection. Missing-input CLI refuses; scripts are excluded by default ESLint config (library and test lint passed). Existing isolated PostgreSQL acceptance now uses the preparation helper; hosted CI pending. Updated commissioning/bootstrap documentation to reflect earlier successful isolated gates. Actual customer, authorized operator enrollment, physical acceptance and offsite destination still required. No production writes or real signing keys created.
- [x] Meter recurrence 59d91d1b deployed via 47866427206. Vendor review handoff #856 exact CI 47864006253 passed all 11 checks, merged 303c84bf; combined CI 47883103103 pending.
- [x] Build offline customer allocation proposal and runtime configuration preflight: unique reserved customer database/owner, app and dedicated cache service/ports, storage/config paths, approved hostname zone, inventory-bound digest, minimal Repairs contract and explicit dynamic profile. Refuse collisions, mismatched database/cache/paths, cross-origin overrides and reused runtime secrets within the submitted config. Ten focused regressions and library lint passed; no host changes, credentials or actual allocation. Physical reservations, real operator enrollment, customer identity, DNS/TLS, backup and witnessed acceptance remain explicit deployment gates. Full CI required.
- [x] #857 initial hosted run 47883743299 failed on one inferred test fixture type (TS2339); corrected with explicit environment map type, ten local tests passed and pushed fc70fb76. Extended the same candidate with dedicated non-login app/cache account reservations, isolated AI vault/master paths and reviewed systemd/Redis configuration rendering. Eleven focused tests and library lint passed. Templates are not installed services; actual permissions, ACL enrollment, runtime compatibility, resource limits and live commissioning require authorized host validation. No production changes.
- [x] Vendor approval handoff 303c84bf main CI 47883103103 and deploy 47886034090 passed; live health verified. Installation #857 updated head 8c1bb81d passed six initial gates including TypeScript and production builds; full browser acceptance was still running when checked.
- [x] Add read-only local host reservation preflight to a separate dependent candidate: checks TCP listeners, service identities/groups, loaded unit names, canonical root-owned path ancestors and operator-selected disk capacity. Fifteen focused regressions and lint passed; real VPS socket parser, filesystem capacity and existing path observation smoke passed without provisioning. No actual customer target was invented or checked. DNS/TLS, database cluster and name reservations, artifact provenance, network/memory capacity, exclusive allocation lock and startup/recovery are explicitly unverified. No production writes. Full CI and parent candidate acceptance required.
- [x] Extend compact action menu pattern to PM Trigger table/cards, Queue Manager, Planner Workbench backlog and Reliability failure modes. Shared accessible RowActionsMenu isolates row click events, preserves handlers and permissions, disables in-flight trigger toggles and retains confirmation flows. Twenty-five focused contract regressions and lint passed; full CI/visual verification pending. No production data changes.
- [x] #860 first CI 47892586572 failed on two existing Queue Manager icon ElementType diagnostics; corrected with LucideIcon. Extended same candidate to inventory adjustments, material requisitions, inter-plant transfers, internal transfers and purchase orders. Preserve all state/permission gates, disabled count evidence, busy states and existing custody/approval callbacks. Purchase-order approval now visible on small screens; three browser scenarios updated to select menu item. 29 focused contract/permission tests and lint passed; full CI/browser verification outstanding. No production writes.
- [x] Asset detail UI repair from user screenshots (Stenter): replace the four inline component actions with a single accessible Radix row menu; preserve handlers, parameter permission, and BOM/Digital Twin module gates. Compact table spacing, wrap names/codes, remove fixed 860px minimum width, reserve header close-button space, support dark summary cards. Remove duplicate Meters heading/card, align responsive fields and submit button, distinguish unknown readings from zero and load failure. Thirty focused contract/permission regressions and component lint passed. Extended desktop keyboard and 360px browser menu acceptance; hosted CI and deployed visual verification outstanding. No production data changes.
- [x] Resolve #860 backlog-only merge conflict and the failed PM Trigger browser scenario (three old Edit button selectors now use the accessible action menu); updated candidate c9d3e308 pushed. Resolve #858 conflicts, preserving the reviewed host checker and main UI changes, updated candidate 008568f1 pushed. Both need fresh CI. #859 main CI 47895861668 still running at last observation.
- [x] Consolidate Production Orders actions, implement actual detail and limited planned-order metadata editor, require observed completion quantity (including real zero; no assumed production), retain confirmation for cancellation. Enforce read permission, plant write grant on create/update/cancel/release/start/complete; require an existing plant for new orders; reject direct lifecycle bypass and cancellation after start. Conditional status/plant/updatedAt writes and audit in one transaction on direct mutations. Generic errors and 409 on stale state. Thirteen focused regression tests and component/route lint passed. Actual DB transaction concurrency and browser deployment still need hosted acceptance; older clients that edited quantity/status directly or completed without observed quantity must use the reviewed workflow. No production writes.
- [x] Stenter UI #859 exact CI 47891537430 passed all 11 checks, merged 200874c3; main CI 47895861668 pending. Move all inline row actions into existing dropdown menus for repair material requests, tool transfers, spare returns and damaged tool reports; retain original handlers, authorization predicates, quantity limits, confirmation dialogs and in-flight issue/pick guards. Remove duplicate transfer receipt action. Update two affected browser scenarios. 32 focused custody/approval contract regressions and component lint passed. Hosted browser acceptance and production deployment pending. Production order actions remain a separate review item (existing View/Edit placeholders and write endpoint scope require verification before adding functionality). No production writes.

### System-owner-exclusive licensing authority — 2026-12-08
- [x] Remove customer licensing UI and deny all license mutation fields at customer API boundary, including legacy delegated licensing permissions. Expose only valid owner-licensed modules and activation controls; no license key or vendor actor identity.
- [x] Reviewed vendor grant/revoke transaction owns both license levels, preserves valid uninterrupted activation on renewal and leaves new grants inactive. Signed preview digest changed; regenerate stale approvals. 39 focused tests passed; isolated PostgreSQL and fresh installation browser CI updated.
- [ ] Exact-head CI, merge, certified deployment and GTP Repairs-only canary. Preserve current entitlement records; no live grant, revocation or activation test.
- [ ] Integrate reviewed licensing execution into the enterprise owner workspace with independently commissioned authorities and privileged worker.

### PM direct assignment frequency and edit integrity — 2027-01-01
- [x] Integrated #965–#970 through #971: all twelve exact-head hosted jobs passed, including PostgreSQL migration validation, Repairs UAT and platform browser shards. Merged as `988e574cfdad58025395faaee0a6998ec3135d06`; main CI and production cutover remain separate gates.
- [x] Prevent silent cadence changes when editing calendar, meter or event assignments independently of PM classification. Preserve the current meter due threshold on metadata-only single and bulk edits; only an explicit interval/source change rebaselines from a verified observed meter. Reject invalid, negative, future and unrepresentable meter baselines; validated observed zero remains valid.
- [x] Fence assignment edits against concurrent recurrence updates by matching the previously observed revision timestamp; use a single transaction for direct assignment and its audit record. Return an explicit refresh conflict for stale edits.
- [x] Use direct calendar frequency rather than maintenance classification for near-due planning and planned-early bundles. Do not treat an event assignment with an old date as calendar work.
- [ ] Hosted acceptance: create a fresh synthetic asset, assembly, part, observed meter and independent calendar/usage assignments in the explicitly isolated full PM-enabled Repairs UAT database. Edit metadata, deny another-plant edit, generate due work once, execute and verify as separate roles, close, check next due and repeat-generation refusal, confirm scoped CSV evidence. No customer or production records used.
- [ ] Verify exact-head CI and combined deployment before PM acceptance. GTP remains Repairs-only; actual customer assets/parameters, engineer-approved CAD and witnessed acceptance are separate dependencies.
- [x] Main CI 53152459960 exposed two New Year date-dependent test fixtures; corrected both to use relative current dates. Both previously failing suites passed (32 tests); 137 PM suites (701 tests), targeted TypeScript and Repairs typecheck passed. Hosted full CI and real PostgreSQL browser execution are still required.
