-- Do not infer historical movement locations. New supported writers capture
-- the location and unit from the exact snapshot used for their quantity claim.
ALTER TABLE "stock_movements"
  ADD COLUMN "allocationPlantId" TEXT,
  ADD COLUMN "allocationLocationId" TEXT,
  ADD COLUMN "allocationUnit" TEXT;
