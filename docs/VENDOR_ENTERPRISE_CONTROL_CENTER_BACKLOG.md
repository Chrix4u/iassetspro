# Enterprise Control Center — implementation and acceptance backlog
Owner-approved scope: 2026-12-08. This is a separate Lightworld vendor service, not a customer administrator.
Do not claim a milestone complete until actual functional acceptance passes. All displayed values must have provenance; unknown values are unavailable, never synthetic zeros.
## Delivery order
- [ ] Executive dashboard, scoped portfolio licensing overview, expiry watchlist, customer directory, responsive navigation.
- [ ] Owner account security: session management and security-event audit, individual identities, password rotation/recovery, MFA enrollment and recovery, reauthentication for sensitive actions, durable independent event retention.
- [ ] License operations: receipt-bound review, actual database preview, independent approval, guarded execution worker, status reconciliation, dependency/drain checks, activation/renewal/revocation acceptance. Console must never inherit customer write credentials or signing keys. Existing separate vendor authorization and company activation semantics remain intact.
- [ ] Customer registration, installation proposal, allocation inventory and reservation locks, dedicated PostgreSQL/Redis/app identities, verified artifact, TLS/DNS, onboarding, commissioning and recovery evidence. No automatic provisioning from an unreviewed form.
- [ ] Commercial control: packages, price versions, subscriptions, invoices, payment reconciliation, refunds, renewal notices and revenue reports. Start with independent vendor records; do not infer payment from a license.
- [ ] Operations: genuine health metrics, deployment/release inventory, backups and restore rehearsals, expiry/incident notifications and customer support. Maintain active plus verified rollback; no deletion of active or unpushed work.
- [ ] Role-scoped UI and APIs, customer isolation, mobile/desktop acceptance, PostgreSQL transaction rehearsals and actual browser canaries. Verify pilot Repairs-only restrictions after releases.
## Constraints
No customer license or commercial changes during feature acceptance. Unknown provider credentials, pricing, recipients and approval signers are commissioning dependencies, not invented configuration. No destructive operation without separate authorization. Keep GTP and engineering installations isolated.

## First vertical slice — 2026-12-09
- Implemented scoped executive overview and license portfolio with five-installation pagination, measured expiry watchlist and explicit unavailable evidence.
- Implemented read-only receipt review with live observed module state, existing execution evidence and immutable receipt download.
- Implemented owner account security view, same-origin revocation of all sessions belonging to the authenticated operator, and login/logout/review audit events.
- Focused local acceptance: 29 tests across six files passed, including foreign customer and operator rejection, exact-origin revocation, isolation of another operator's session and original receipt preservation.
- No production licensing writes, signing keys, customer allocation or commercial ledger changes. Hosted exact-head CI, certified console deployment and authenticated responsive browser acceptance remain required. MFA, credential recovery, durable audit retention and independently signed execution remain separate milestones.

## Reviewed customer database allocation candidate — 2026-12-09
- Added a separate private operator preview/apply utility bound to the reviewed allocation plan and PostgreSQL system identifier; checks reserved names under a cluster lock and refuses partial/repeated allocation.
- Restricted owner is initially NOLOGIN, database connections start disabled, PUBLIC privileges are revoked, and login is enabled last with a SCRAM verifier. No automated destructive rollback. Other database ACLs and authentication policy must be verified separately.
- Seven focused tests passed. Added real disposable PostgreSQL acceptance to required CI; result pending. No real customer database or role was created.

## Receipt execution and reconciliation candidate
- Separate root-controlled one-shot operator worker, bound to saved receipt, independently verified signatures, registered database endpoint, exact preview digest and explicit approval fingerprint.
- Read-only check, one write at most per invocation, exact completion evidence comparison, and reconciliation without automatic retries.
- No browser write credentials, automatic grants, signer enrollment or live licensing changes. Backup/drain acceptance and durable independent audit retention remain operator requirements.
- Added isolated PostgreSQL CI fixture coverage for check, apply and already-completed result. Hosted verification required.

## New customer private configuration package
- Generates reviewed-plan-bound staged app/cache environment, separate random credentials, named Redis ACL, AI master key and service templates with exclusive owner-private file creation.
- No overwrites, credential logging, live service installs or allocations. Staging is not deployment or credential rotation.
- Local focused config/planning/allocation suite: 18 passed; real socket-only disposable Redis 6.2 ACL and BullMQ round trip passed. Hosted isolated Redis 7 rehearsal added to required CI.
- Host account and directory allocation, artifact installation, TLS/DNS, recovery and actual customer acceptance remain open.

## Reviewed host account and directory allocation candidate
- Root-only preview/apply path bound to reviewed plan, capacity policy and exact resource digest; rechecks live collisions under the shared deployment lock.
- Dedicated locked non-login app/cache accounts and groups, ordered exclusive directories, owner/mode verification and fail-closed partial allocation handling.
- 15 focused tests passed and Linux inherited descriptor lock verified in a disposable file. No live accounts, storage paths or customer resources created. Real isolated OS provisioning and end-to-end commissioning remain required.

## Reviewed customer runtime and service installation candidate
- Validates exact existing staged configuration bytes, previously allocated host identities/paths, unused ports, empty destinations and reviewed certified archive under deployment lock.
- Exclusive new runtime extraction, private configuration and service unit installation with verified file modes, initial release link last; no service startup or automatic destructive rollback.
- Local focused TypeScript suite: 22 passed; three disposable Python extraction tests passed. Full hosted CI, disposable OS/service installation and private commissioning acceptance remain required.

## Offline first administrator and guarded startup candidate
- Offline new-customer administrator creation guarded by exact database owner, private ACL, migration history, empty operational data and core-only catalog; shared advisory lock with existing first-run endpoint.
- Rechecks installed archive tree and staged service bytes, inactive service identities, exact first-admin evidence, starts dedicated Redis then app, verifies loopback listeners and health; attempts to stop only attempted customer services on failure.
- 19 focused TypeScript and four temporary Python archive tests passed. Actual isolated database first-admin rehearsal and systemd startup acceptance remain open. No real customer account, database or service was changed.

## Reviewed Cloudflare DNS publication candidate
- Create-only proxied A record, exact approved zone and existing Full (strict) setting, direct trusted origin TLS, same-customer and exact-release health binding, closed first-admin gate and independent recovery evidence digest.
- Provider record readback and separate read-only public HTTPS acceptance; no overwrite, deletion, automatic retry, zone-wide TLS change or proxy/certificate installation.
- New generated installations have a non-secret installation ID; older staged packages need separately reviewed migration, not credential regeneration.
- 35 focused tests passed (including mocked provider transport). Hosted CI, real test-zone acceptance, proxy/certificate provisioning, independently verified recovery and full customer acceptance remain required.

## Customer origin template and certificate preparation candidate
- Deterministic dedicated Nginx virtual host and proxy include for exact customer hostname/loopback port; reviewed startup receipt, certificate hostname/key/chain/validity and system trust validation; exclusive private staging with no key output.
- 19 focused tests passed plus one isolated real Nginx syntax test. No live nginx reload, DNS, certificate issuance or customer changes. Actual ACME issuance/renewal and guarded installation/activation of the combined proxy configuration remain open.

## Initial Webuzo origin activation candidate
- Baseline-bound exclusive virtual-host addition, reviewed certificate/startup/recovery evidence, conservative hostname collision rejection, combined config comparison, target master identity check, HTTPS verification and candidate quarantine on failure.
- 23 focused tests including isolated real Nginx syntax passed. No live reload or certificate installation. Shared proxy maintenance coordination, disposable activation/rollback rehearsal, ACME issuance/renewal and actual customer acceptance remain outstanding.

## Recovery, certificate and commercial administration batch
- Cold new-installation backup capture, streamed integrity verification and typed fresh isolated recovery attestation required by origin/DNS gates. Actual isolated restore and recurring backup schedule remain unverified.
- Exact DNS-01 Certbot issuance/renewal candidate, private lineage and trusted certificate staging. Missing Cloudflare DNS authenticator on current host; live certificate replacement and scheduled renewal remain open.
- Independent commercial journal validates immutable package price versions, subscriptions, invoices, payment references, linked refunds and currency amounts in integer minor units; scoped read-only Super Admin commercial workspace with unavailable evidence state. No inference from licensing, no provider settlement, no new commercial records. Owner journal mutation controls, provider reconciliation, tax/credit notes, notices and complete commercial acceptance remain open.
- Explicit commercial scope; existing sessions are invalidated on authorization changes and each operator is capped at eight active sessions. MFA enrollment/recovery and independent durable audit retention remain open.
- No real customer, shared proxy, certificate, licensing or payment modifications performed.

## Reviewed commercial event mutation and reporting
- Owner-only exact baseline/event digest, validated append, retained before/after snapshots, atomic canonical journal replacement and readback; duplicate, stale and uncertain outcomes refused without automatic retry.
- Currency-separated recorded settlements and 30-day renewal watchlist, no cross-currency sums or inferred revenue.
- 31 focused tests passed and actual disposable root-private file append/replay rehearsal passed. Browser write/request workflow, authorized projection publication, independent audit/signature custody, provider reconciliation and automatic notices remain open. No live commercial records or licenses changed.

## Recurring recovery evidence monitor candidate
- Separately evaluates latest backup freshness, four private artifact checksums and recent isolated restore attestation for the same reviewed plan; missing, stale, mismatched or tampered evidence fails closed.
- Scheduled read-only monitor CLI and least-privilege-oriented systemd service/timer templates; no credential file or customer database access, no automatic restore or backup creation.
- 14 focused tests including real disposable private artifact hashing and tamper detection. Live timer installation, real customer capture/restore, off-host custody and alert delivery remain open.

## Minimal Repairs readiness comparison
- Added a read-only customer detail comparison against the five required standalone modules. Separates owner licensing, customer activation, unavailable catalog entries and ambiguity; reports optional active modules without assuming contract violation.
- 30 focused tests passed, including existing vendor scope and presentation regressions. Actual customer module verification and witnessed pilot acceptance remain outstanding; no customer entitlement changes.

## Dedicated release retention inventory
- Read-only root inventory for the known vendor and GTP dedicated installations; checks the exact active symlink, running main process directory, explicit retained rollback revision, canonical release metadata and runtime entrypoint under the existing deployment lock.
- Measures allocated storage and separates retired review candidates from unrecognized holds; stable inventory digest, no deletion authorization. Five disposable Python tests passed; live read-only inventories verified seven vendor and five GTP release directories with eight older review candidates totaling approximately 2.17 GiB.
- The designated rollback is the previously healthy deployed revision, not proof of current recoverability. Dependency checks, independent durable artifact/recovery verification, host coordination and explicit deletion authorization remain mandatory before removing any release.

## Redis readiness correction
The previous health response checked an in-process memory cache, not the external Redis service. The API now reports a separate bounded authenticated Redis PING with no fallback, no key/queue writes, no retry, and a one-second per-process coalescing window. A configured Redis outage degrades readiness with HTTP 503. A dedicated installation ID also requires Redis configuration; legacy memory-only installations explicitly report not_configured. Raw database exception details are no longer exposed publicly. This is connectivity evidence, not a queue durability or restore test; retain the existing independent BullMQ deployment preflight. Local focused regression tests cover connection errors, deadlines, fallback labeling, concurrency and HTTP status. Live acceptance requires the exact merged certified release.

## Customer-scoped commercial invoice statement
The commercial workspace now exports the complete authorized invoice projection as a downloadable CSV, including observation timestamp, customer/invoice/subscription identifiers, currency, invoiced amount, recorded receipts and refunds, net receipts, outstanding amount, due date and status. Amounts retain exact minor-unit formatting, currencies remain separate, identifiers are formula-neutralized, and raw journal actors or provider references are not exported. The existing explicit commercial scope is checked before journal access; unavailable or invalid evidence does not return an attachment. This is a recorded operator statement, not a provider-confirmed receipt, statutory invoice, tax report, or payment transaction. 29 focused tests passed including HTTP scope, confidentiality, formula-safe CSV, settlements and existing view/journal regressions. Live export acceptance and payment integration remain outstanding.

## Searchable client/contract references and expiry extension candidate
- Searchable registered client directory and cross-client scoped contract-reference index; reviewed contract projection and visible saved references populate the per-client selector. Generated request codes are clearly distinguished from signed contracts.
- Explicit expiry extension draft preserves original UTC start, rejects shortening and does not implicitly activate expired modules. Existing reviewed execution boundary remains unchanged.
- No new production contracts, license grants, commercial transactions or credentials are created by this candidate. Reviewed actual contract catalog publication, direct browser approval/execution, complete onboarding and password-management commissioning remain outstanding.

## Browser signed approval handoff candidate
- Optional scoped HTTPS handoff page accepts only independently signed version-two receipt-bound approvals. Exact target, signatures, expiry and receipt are verified before durable idempotent submission. No private keys or write connection in web service.
- Existing independent execution tool supports root-reviewed handoff evidence; actual transactional preview, explicit approval fingerprint, backup/drain verification and exact completion reconciliation remain mandatory.
- Production public-key registry, operational authorization, verified recovery evidence, execution worker commissioning and browser acceptance remain required; no live license was changed.
