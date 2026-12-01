-- Add explicit reviewed ownership of inventory locations. Existing locations
-- intentionally remain unassigned until authorized physical verification.
BEGIN;
ALTER TABLE "inventory_locations" ADD COLUMN "plantId" TEXT;
ALTER TABLE "inventory_locations" ADD CONSTRAINT "inventory_locations_plantId_fkey" FOREIGN KEY ("plantId") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "inventory_locations_plantId_isActive_idx" ON "inventory_locations"("plantId", "isActive");
COMMIT;
