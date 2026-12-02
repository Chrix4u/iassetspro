BEGIN;
CREATE TABLE "inventory_interplant_transfers" (
  "id" TEXT NOT NULL,
  "transferNumber" TEXT NOT NULL,
  "sourceItemId" TEXT NOT NULL,
  "destinationItemId" TEXT NOT NULL,
  "sourcePlantId" TEXT NOT NULL,
  "destinationPlantId" TEXT NOT NULL,
  "sourceLocationId" TEXT NOT NULL,
  "destinationLocationId" TEXT NOT NULL,
  "sourceItemCode" TEXT NOT NULL,
  "destinationItemCode" TEXT NOT NULL,
  "sourceItemName" TEXT NOT NULL,
  "destinationItemName" TEXT NOT NULL,
  "sourcePlantName" TEXT NOT NULL,
  "destinationPlantName" TEXT NOT NULL,
  "sourceLocationName" TEXT NOT NULL,
  "destinationLocationName" TEXT NOT NULL,
  "unit" TEXT NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "unitCost" DOUBLE PRECISION NOT NULL,
  "transferValue" DOUBLE PRECISION NOT NULL,
  "equivalenceReason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "receivedById" TEXT,
  "cancelledById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "cancellationReason" TEXT,
  "sourceMovementId" TEXT,
  "destinationMovementId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "inventory_interplant_transfers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_interplant_transfer_valid" CHECK ("sourceItemId"<>"destinationItemId" AND "sourcePlantId"<>"destinationPlantId" AND "sourceLocationId"<>"destinationLocationId" AND quantity>0 AND quantity<'Infinity'::float8 AND "unitCost">=0 AND "unitCost"<'Infinity'::float8 AND "transferValue">=0 AND "transferValue"<'Infinity'::float8 AND status IN ('pending','approved','completed','cancelled'))
);
CREATE UNIQUE INDEX "inventory_interplant_transfers_transferNumber_key" ON "inventory_interplant_transfers"("transferNumber");
CREATE UNIQUE INDEX "inventory_interplant_transfers_sourceMovementId_key" ON "inventory_interplant_transfers"("sourceMovementId");
CREATE UNIQUE INDEX "inventory_interplant_transfers_destinationMovementId_key" ON "inventory_interplant_transfers"("destinationMovementId");
CREATE INDEX "inventory_interplant_transfers_sourcePlantId_createdAt_idx" ON "inventory_interplant_transfers"("sourcePlantId","createdAt");
CREATE INDEX "inventory_interplant_transfers_destinationPlantId_createdAt_idx" ON "inventory_interplant_transfers"("destinationPlantId","createdAt");
CREATE INDEX "inventory_interplant_transfers_sourceItemId_status_idx" ON "inventory_interplant_transfers"("sourceItemId",status);
CREATE INDEX "inventory_interplant_transfers_destinationItemId_status_idx" ON "inventory_interplant_transfers"("destinationItemId",status);

CREATE FUNCTION inventory_guard_interplant_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR ROW(OLD."currentStock",OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."unitCost",OLD."isActive",OLD."itemCode",OLD.name,OLD.category,OLD."supplierPartNumber")
     IS DISTINCT FROM ROW(NEW."currentStock",NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."unitCost",NEW."isActive",NEW."itemCode",NEW.name,NEW.category,NEW."supplierPartNumber") THEN
    IF EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status='approved' AND (t."sourceItemId"=OLD.id OR t."destinationItemId"=OLD.id)) THEN
      RAISE EXCEPTION 'Complete or cancel approved inter-plant transfer before changing item balances or identity' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_interplant_hold_guard BEFORE UPDATE OR DELETE ON "inventory_items" FOR EACH ROW EXECUTE FUNCTION inventory_guard_interplant_hold();

CREATE FUNCTION inventory_guard_interplant_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='in_transit' AND EXISTS (SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status='approved' AND (t."sourceItemId"=NEW."itemId" OR t."destinationItemId"=NEW."itemId")) THEN
    RAISE EXCEPTION 'An approved inter-plant transfer already holds this item' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_interplant_overlap_guard BEFORE INSERT OR UPDATE ON "inventory_transfers" FOR EACH ROW EXECUTE FUNCTION inventory_guard_interplant_overlap();
COMMIT;
