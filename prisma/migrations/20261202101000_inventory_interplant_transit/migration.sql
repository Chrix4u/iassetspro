BEGIN;
ALTER TABLE "inventory_interplant_transfers" ADD COLUMN "dispatchedAt" TIMESTAMP(3), ADD COLUMN "dispatchedById" TEXT, ADD COLUMN "returnMovementId" TEXT;
CREATE UNIQUE INDEX "inventory_interplant_transfers_returnMovementId_key" ON "inventory_interplant_transfers"("returnMovementId");
ALTER TABLE "inventory_interplant_transfers" DROP CONSTRAINT "inventory_interplant_transfer_valid";
ALTER TABLE "inventory_interplant_transfers" ADD CONSTRAINT "inventory_interplant_transfer_valid" CHECK ("sourceItemId"<>"destinationItemId" AND "sourcePlantId"<>"destinationPlantId" AND "sourceLocationId"<>"destinationLocationId" AND quantity>0 AND quantity<'Infinity'::float8 AND "unitCost">=0 AND "unitCost"<'Infinity'::float8 AND "transferValue">=0 AND "transferValue"<'Infinity'::float8 AND status IN ('pending','approved','in_transit','completed','cancelled'));
-- Existing completed/approved/cancelled rows are not replayed or assigned
-- fabricated dispatch evidence. Only newly dispatched rows have transit stock.
CREATE OR REPLACE FUNCTION inventory_guard_interplant_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR ROW(OLD."currentStock",OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."unitCost",OLD."isActive",OLD."itemCode",OLD.name,OLD.category,OLD."supplierPartNumber")
     IS DISTINCT FROM ROW(NEW."currentStock",NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."unitCost",NEW."isActive",NEW."itemCode",NEW.name,NEW.category,NEW."supplierPartNumber") THEN
    IF EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status IN ('approved','in_transit') AND (t."sourceItemId"=OLD.id OR t."destinationItemId"=OLD.id)
      AND NOT (TG_OP='UPDATE' AND pg_trigger_depth()>1 AND t.status='in_transit' AND t."sourceItemId"=OLD.id AND t."sourceMovementId" IS NULL
       AND ROW(OLD."plantId",OLD."locationId",OLD."unitOfMeasure",OLD."unitCost",OLD."isActive",OLD."itemCode",OLD.name,OLD.category,OLD."supplierPartNumber")
           IS NOT DISTINCT FROM ROW(NEW."plantId",NEW."locationId",NEW."unitOfMeasure",NEW."unitCost",NEW."isActive",NEW."itemCode",NEW.name,NEW.category,NEW."supplierPartNumber")
       AND EXISTS(SELECT 1 FROM "stock_movements" m WHERE m."referenceType"='interplant_transfer' AND m."referenceId"=t.id AND m."itemId"=OLD.id AND m.type='out'
        AND m."allocationLocationId"=t."sourceLocationId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationUnit"=t.unit AND m.quantity=t.quantity
        AND m."previousStock"=OLD."currentStock" AND m."newStock"=NEW."currentStock" AND m."allocationBefore"-m."allocationAfter"=t.quantity))) THEN
      RAISE EXCEPTION 'Complete or cancel the approved or dispatched inter-plant transfer before changing stock or identity' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
-- Commit-time validation prevents a transit state with no matching physical debit
-- and requires exactly one recorded receiving or return leg on exit from transit.
CREATE FUNCTION inventory_validate_transit_posting() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t "inventory_interplant_transfers"%ROWTYPE;
BEGIN
 SELECT * INTO t FROM "inventory_interplant_transfers" WHERE id=NEW.id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF t.status='in_transit' OR t."dispatchedAt" IS NOT NULL THEN
   IF t.status NOT IN ('in_transit','completed','cancelled') OR t."dispatchedAt" IS NULL OR t."dispatchedById" IS NULL OR t."sourceMovementId" IS NULL
      OR NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m.id=t."sourceMovementId" AND m."referenceType"='interplant_transfer' AND m."referenceId"=t.id AND m."itemId"=t."sourceItemId" AND m.type='out' AND m.quantity=t.quantity AND m."allocationLocationId"=t."sourceLocationId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationUnit"=t.unit AND m."allocationBefore"-m."allocationAfter"=t.quantity)
      OR (t.status='in_transit' AND (t."destinationMovementId" IS NOT NULL OR t."returnMovementId" IS NOT NULL))
      OR (t.status='completed' AND (t."receivedAt" IS NULL OR t."receivedById" IS NULL OR t."returnMovementId" IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m.id=t."destinationMovementId" AND m."referenceType"='interplant_transfer' AND m."referenceId"=t.id AND m."itemId"=t."destinationItemId" AND m.type='in' AND m.quantity=t.quantity AND m."allocationLocationId"=t."destinationLocationId" AND m."allocationPlantId"=t."destinationPlantId" AND m."allocationUnit"=t.unit AND m."allocationAfter"-m."allocationBefore"=t.quantity)))
      OR (t.status='cancelled' AND (t."cancelledAt" IS NULL OR t."cancelledById" IS NULL OR t."destinationMovementId" IS NOT NULL OR NOT EXISTS(SELECT 1 FROM "stock_movements" m WHERE m.id=t."returnMovementId" AND m."referenceType"='interplant_transfer_return' AND m."referenceId"=t.id AND m."itemId"=t."sourceItemId" AND m.type='in' AND m.quantity=t.quantity AND m."allocationLocationId"=t."sourceLocationId" AND m."allocationPlantId"=t."sourcePlantId" AND m."allocationUnit"=t.unit AND m."allocationAfter"-m."allocationBefore"=t.quantity))) THEN
      RAISE EXCEPTION 'Transit custody requires verified linked movement evidence' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER inventory_transit_posting_check AFTER INSERT OR UPDATE ON "inventory_interplant_transfers" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inventory_validate_transit_posting();
CREATE OR REPLACE FUNCTION inventory_guard_interplant_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='in_transit' AND EXISTS (SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status IN ('approved','in_transit') AND (t."sourceItemId"=NEW."itemId" OR t."destinationItemId"=NEW."itemId")) THEN
    RAISE EXCEPTION 'An approved inter-plant transfer already holds this item' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION inventory_retire_empty_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 i "inventory_items"%ROWTYPE;
 a "inventory_stock_allocations"%ROWTYPE;
BEGIN
 SELECT * INTO i FROM "inventory_items" WHERE id=NEW."itemId" FOR UPDATE;
 IF NOT FOUND OR i."plantId"<>NEW."plantId" OR i."itemCode"<>NEW."itemCode" OR i."unitOfMeasure"<>NEW.unit OR i."locationId" IS NULL OR i."locationId"=NEW."locationId" THEN
  RAISE EXCEPTION 'Only a reconciled secondary allocation may be retired' USING ERRCODE='23514';
 END IF;
 SELECT * INTO a FROM "inventory_stock_allocations" WHERE id=NEW."allocationId" AND "itemId"=i.id AND "locationId"=NEW."locationId" FOR UPDATE;
 IF NOT FOUND OR a."availableQty"<>0 OR a."plantId"<>i."plantId" OR a."unitOfMeasure"<>i."unitOfMeasure" OR a."isActive"<>i."isActive" THEN
  RAISE EXCEPTION 'Secondary allocation changed or is not empty' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM "inventory_locations" l WHERE l.id=NEW."locationId" AND l."plantId"=i."plantId")
 OR (SELECT count(*) FROM "inventory_stock_allocations" x WHERE x."itemId"=i.id AND x."locationId"=i."locationId")<>1
 OR NOT(i."currentStock">=0 AND i."currentStock"<'Infinity'::float8)
 OR NOT(abs((SELECT sum(x."availableQty") FROM "inventory_stock_allocations" x WHERE x."itemId"=i.id)-i."currentStock")<=1e-9)
 OR EXISTS(SELECT 1 FROM "inventory_stock_allocations" x WHERE x."itemId"=i.id AND (x."plantId"<>i."plantId" OR x."unitOfMeasure"<>i."unitOfMeasure" OR x."isActive"<>i."isActive" OR x."locationId" IS NULL OR NOT(x."availableQty">=0 AND x."availableQty"<'Infinity'::float8))) THEN
  RAISE EXCEPTION 'Allocation balance or identity requires reconciliation' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM "inventory_request_items" r WHERE r."itemId"=i.id AND r."quantityReserved">0)
 OR EXISTS(SELECT 1 FROM "repair_material_requests" r WHERE r."itemId"=i.id AND (r."stockReserved" OR r."quantityIssued">0) AND r.status NOT IN ('closed','rejected','cancelled'))
 OR EXISTS(SELECT 1 FROM "spare_part_returns" r WHERE r."itemId"=i.id AND r.status NOT IN ('returned_to_store','disposed','rejected'))
 OR EXISTS(SELECT 1 FROM "receiving_records" r WHERE r."itemId"=i.id AND r."custodyStatus" IN ('quarantined','in_repair'))
 OR EXISTS(SELECT 1 FROM "inventory_transfers" t WHERE t."itemId"=i.id AND t.status IN ('pending','in_transit'))
 OR EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status IN ('pending','approved','in_transit') AND (t."sourceItemId"=i.id OR t."destinationItemId"=i.id))
 OR EXISTS(SELECT 1 FROM "inventory_adjustments" r WHERE r."itemId"=i.id AND r.status='pending') THEN
  RAISE EXCEPTION 'Resolve open item custody, transfers and counts before retiring empty allocations' USING ERRCODE='23514';
 END IF;
 IF length(trim(NEW.reason))<5 THEN RAISE EXCEPTION 'Retirement reason required' USING ERRCODE='23514'; END IF;
 DELETE FROM "inventory_stock_allocations" WHERE id=a.id;
 INSERT INTO "inventory_balance_events" ("itemId","itemCode","plantId","locationId","eventType","quantityBefore","unitBefore","activeBefore") VALUES(i.id,i."itemCode",i."plantId",a."locationId",'empty_allocation_retired',0,i."unitOfMeasure",i."isActive");
 UPDATE "inventory_items" SET "updatedAt"=CURRENT_TIMESTAMP WHERE id=i.id;
 RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION inventory_guard_location_deactivation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD."isActive" AND NOT NEW."isActive" AND (
 EXISTS(SELECT 1 FROM "inventory_stock_allocations" a WHERE a."locationId"=OLD.id)
 OR EXISTS(SELECT 1 FROM "inventory_transfers" t WHERE t.status IN ('pending','in_transit') AND (t."fromLocationId"=OLD.id OR t."toLocationId"=OLD.id))
 OR EXISTS(SELECT 1 FROM "inventory_interplant_transfers" t WHERE t.status IN ('pending','approved','in_transit') AND (t."sourceLocationId"=OLD.id OR t."destinationLocationId"=OLD.id))
 OR EXISTS(SELECT 1 FROM "receiving_records" r WHERE r."stockLocationId"=OLD.id AND r."custodyStatus" IN ('quarantined','in_repair'))
 OR EXISTS(SELECT 1 FROM "spare_part_returns" r WHERE r."stockLocationId"=OLD.id AND r.status NOT IN ('returned_to_store','disposed','rejected'))
 OR EXISTS(SELECT 1 FROM "repair_material_requests" r WHERE r."stockLocationId"=OLD.id AND (r."stockReserved" OR r."quantityIssued">0) AND r.status NOT IN ('closed','rejected','cancelled'))
 OR EXISTS(SELECT 1 FROM "inventory_request_items" r WHERE r."reservationLocationId"=OLD.id AND r."quantityReserved">0)
 ) THEN RAISE EXCEPTION 'Location has open inventory assignments or custody' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;
COMMIT;
