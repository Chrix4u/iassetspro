# Customer Module Renewals Implementation Plan

> Execute in phases with red-green tests and exact-head review.
**Goal:** Client single/bulk renewal requests and safe vendor-authorized fulfilment.
**Architecture:** isolated customer request journal, scoped vendor read/review, existing protected entitlement execution; certified quote/payment orchestration separately.
**Tech stack:** Next.js, Prisma PostgreSQL, TypeScript, Vitest, Playwright, private vendor console.
**Spec:** docs/superpowers/specs/2027-01-01-customer-module-renewals-design.md

1. [x] Expiry tone regression red/green (getModuleLicenseTone, SettingsModulesPage; PR 974).
2. [ ] Design additive request table+items (company/installation, module code & observed dates, request owner, immutable ID/term, state, dedupe); test strict tenant/profile/permission, duplicate IDs, invalid date, revoked/core, races. Use transaction and server reads, never license writes. API GET/POST under /api/modules/renewals. Ensure no unauthenticated or viewer-only mutations, no secret-bearing projections.
3. [ ] Build customer bulk selection/review modal/status; all selections current authorized catalog, single-flight submit; Playwright tests responsive and exact request persistence/error.
4. [ ] Add narrow vendor request projection, updated inspection-role verification, optional compatibility with old customer DB and no exposure outside registered installations. Super Admin queue with scoped status and exact requested items. Integrate existing signed license receipt review (reference bound to request ID), deny mismatched code/term/customer and stale data. Completion from matching customer audit and expiry; no browser mutation. Test old/new roles and GTP restricted profile. Deployment order: vendor reader backwards compatibility first, additive customer schema, explicit grants, validate scopes, release customer UI only when queue verified.
5. [ ] Implement separate trusted approved quote mapping, exact integer amounts and term, payment initiation + signed webhook + independent read-only provider verification, durable settlement and idempotent renewal claim; sandbox tests of duplicate/partial/replay/wrong scope/refund and lost response. Preserve vendor worker authority and lock/backup policy. If no approved price/term or provider credentials, keep online option unavailable and manual always functional.
6. [ ] Full CI, PostgreSQL migration rehearsal, browser role flow and release with verified backup, rollback and cleanup. No live payment or license changes without actual customer request and authorized vendor policy.
