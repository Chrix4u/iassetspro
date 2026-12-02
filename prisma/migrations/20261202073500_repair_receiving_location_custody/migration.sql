-- Preserve historical receipts/returns as unknown-location records; do not infer custody.
ALTER TABLE "repair_material_requests" ADD COLUMN "stockLocationId" TEXT, ADD COLUMN "stockLocationUnit" TEXT;
ALTER TABLE "spare_part_returns" ADD COLUMN "stockLocationId" TEXT, ADD COLUMN "stockLocationUnit" TEXT;
ALTER TABLE "receiving_records" ADD COLUMN "stockLocationId" TEXT, ADD COLUMN "stockLocationUnit" TEXT;
