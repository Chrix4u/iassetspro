# Location book-balance journal foundation — 2026-12-01

## Implemented
- Preserve the existing single-location InventoryItem balance as the source of recorded quantities. No automatic stock correction or split.
- Transactional migration captures explicitly unverified opening snapshots under a write-blocking table lock, then installs row capture for inserts, updates and deletes. Changes in quantity, unit, active status, item code, plant or location are recorded without requiring each repair, purchase, issue, return, commissioning, adjustment or import path to remember a second balance write. A rollback also rolls back journal rows.
- Separate old/new location buckets protect scope; missing quantity means no row in that bucket, not a witnessed physical receipt or issue. Historical identities are retained as scalar values. The journal is an observation of book state, not a substitute for existing actor/reference audit or StockMovement records. No app mutation endpoint for journal entries. Privileged maintenance/truncate/disabled triggers are outside the capture guarantee.
- Plant-scoped paginated book balance and event view in Inventory Locations. Unowned location requires physical ownership review. No mixed-unit aggregate. Existing mismatches/inactive locations flagged. Physical count remains unverified.
- Isolated database/API test covers initial creation, stock change, metadata-only updates, rollback, relocation, read scope and unchanged total. CI pending.

## Next gates
1. Verify migration and release CI; deploy only after full checks.
2. Authorized count reconciliation, including items with no location or legacy unowned locations. Do not invent opening physical quantities.
3. Implement authoritative multi-location allocations and reservation lifecycle with invariant that their sum equals item total, migrate all stock mutations (including repairs custody, receiving, direct issues, commissioning, adjustments and imports), prevent incompatible legacy writes, then support split/partial transfers and interplant accounting. Journal is not yet a split-stock allocator.
4. Independently witnessed storekeeper acceptance and reconciliation.
