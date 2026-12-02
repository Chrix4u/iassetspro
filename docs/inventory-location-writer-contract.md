# Location-bound stock mutation contract

All seven existing available-stock update paths use inventoryAvailableClaim:
- General requisition reserve and release
- Repairs material custody (reserve, issue without reserve, serviceable return and reconciliation)
- PO receipt
- Quarantine/refurbished receipt release
- Commission reusable tools
- Direct stock in/out/absolute adjustment
- Approved inventory count adjustment

The stock claim compares exact item, plant, nullable location, unit, balance, active status and revision. Concurrent metadata or location changes therefore invalidate stale claims even if aggregate stock quantity is unchanged. New movement records capture allocation plant/location/unit without backfilling historical records. Opening balances are validated. Existing single-bucket trigger maintains projection atomically.

This is a shared writer contract, not yet permission to split. Before enabling split stock, change the allocation persistence contract to support multiple buckets, select explicit locations on every stock writer and custody record, retain original receipt/return and reservation locations, and verify sum of available balances equals item total under concurrency. Independent physical stock count and storekeeper UAT remain required.
