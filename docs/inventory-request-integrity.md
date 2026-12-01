# Inventory request integrity — 2026-12-01

- [x] Scope request lists and KPIs, direct reads, creation, edits and decisions to the selected/authorized plant. New requests derive plant and cost from registered items; reject invalid, duplicate or mixed-plant lines. Only pending requests may be changed. Commit approval/rejection and audit atomically with concurrency protection. Approval does not reserve or issue stock. Existing unassigned or mixed-plant records require explicit reconciliation; no historical rewrite.
- [x] Add isolated database-backed API acceptance for validation, cross-plant access, replay, immutable reviewed status and unchanged stock. UI removes silent quantity fallback and clarifies approval semantics.
- [ ] Exact-head CI, merge, deploy and verify. Complete reservation, fulfillment, release and per-location balance accounting separately before enabling any stock movement on these generic requests.
