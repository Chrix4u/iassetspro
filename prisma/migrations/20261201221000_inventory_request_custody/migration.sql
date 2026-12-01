-- Preserve all prior approvals and quantities. No inferred reservation backfill.
ALTER TABLE "inventory_requests" ADD COLUMN "custodyVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reservationStartedAt" TIMESTAMP(3);
ALTER TABLE "inventory_request_items" ADD COLUMN "quantityReserved" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "quantityReleased" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "reservationLocationId" TEXT,
  ADD COLUMN "reservationUnit" TEXT;
ALTER TABLE "inventory_request_items" ADD CONSTRAINT "inventory_request_reserved_valid"
  CHECK ("quantityReserved" >= 0 AND "quantityReserved" < 'Infinity'::double precision AND "quantityReleased" >= 0 AND "quantityReleased" < 'Infinity'::double precision);
