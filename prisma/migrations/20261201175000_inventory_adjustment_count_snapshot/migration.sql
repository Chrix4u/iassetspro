-- Legacy records deliberately remain without reviewed physical count snapshots.
ALTER TABLE "inventory_adjustments"
  ADD COLUMN "expectedStock" DOUBLE PRECISION,
  ADD COLUMN "countedStock" DOUBLE PRECISION,
  ADD COLUMN "expectedLocationId" TEXT,
  ADD COLUMN "expectedItemUpdatedAt" TIMESTAMP(3);
